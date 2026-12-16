import { getActiveServiceAlerts } from '../utils/serviceAlerts';
import { SORIA_ALL_STOPS } from '../data/soriaLinesData';
import { AVANZA_FULL_SCHEDULES } from '../data/avanzaSchedules';
import { findMatchingStopInSchedule } from '../utils/stopMatcher';
import { interpolateEtaFromAnchor, estimateEtaFromGpsWithDirection, findActiveTripIndexForStop, getEffectiveTopology } from './etaEngine';
import { TOPOLOGY_MAP } from '../data/topologyMap';

const BASE_URL = 'https://soria.avanzagrupo.com';

export function getApiBaseUrl() {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL;
  }
  if (typeof window !== 'undefined') {
    const isCapacitor = window.Capacitor?.isNativePlatform?.() || 
      window.location.protocol === 'capacitor:' || 
      window.location.protocol === 'ionic:' || 
      window.location.protocol === 'file:' ||
      (window.location.hostname === 'localhost' && !window.location.port);
    if (isCapacitor) {
      return 'https://tu-soria.vercel.app';
    }
  }
  return '';
}

export const HUB_STOP_IDS = ['1', '89', '3', '75', '85', '62', '5'];
export const BROKEN_STOPS_BLACKLIST = [
  '10', '11', '13', '16', '21', '22', '30', '44', '96', '98', 
  '99', '101', '105', '106', '107', '108', '109', '110', '111', '112', '113'
];

function getDefaultDestination(lineCode) {
  if (lineCode === 'L1' || lineCode === 'L3') return 'Hospital Sta. Bárbara';
  if (lineCode === 'L2') return 'Polígono / Estación';
  if (lineCode === 'EX') return 'Estación de Autobuses';
  if (lineCode === 'L4' || lineCode === 'L4E') return 'Mariano Granados';
  if (lineCode === 'C') return 'Mariano Granados';
  return 'Mariano Granados';
}

function resolveDestination(bus, lineCode) {
  return bus.desArrivalBusStop || bus.desDepartureBusStop || getDefaultDestination(lineCode);
}

function formatArrivalTime(curMin, mins) {
  const arrHour = Math.floor((curMin + mins) / 60) % 24;
  const arrMin = (curMin + mins) % 60;
  return `${String(arrHour).padStart(2, '0')}:${String(arrMin).padStart(2, '0')}`;
}



function buildEtaRecord(bus, lineCode, mins, curMin, etaSource) {
  return {
    ...bus,
    isLive: etaSource !== 'scheduled',
    desBusLine: lineCode,
    minutesArrive: mins,
    arrivalTime: formatArrivalTime(curMin, mins),
    desArrivalBusStop: resolveDestination(bus, lineCode),
    etaSource
  };
}



export function buildEtasFromLiveBuses(liveBuses, targetStop, targetLines) {
  const now = new Date();
  const curMin = now.getHours() * 60 + now.getMinutes();
  const matchingBuses = [];

  liveBuses.forEach(lb => {
    if (!targetLines.includes(lb.line)) return;

    const bus = {
      latitude: lb.lat,
      longitude: lb.lng,
      idBusSAE: lb.rawId || 'unknown',
      idBus: lb.rawId,
      lat: lb.lat,
      lng: lb.lng
    };
    
    const lineSched = AVANZA_FULL_SCHEDULES[lb.line];
    
    // We don't have hub entries here, so we only use GPS fallback
    const mins = estimateEtaFromGpsWithDirection(bus, targetStop, lb.line, lineSched);
    if (mins === null) return;

    matchingBuses.push(buildEtaRecord(bus, lb.line, mins, curMin, 'gps'));
  });

  matchingBuses.sort((a, b) => a.minutesArrive - b.minutesArrive);
  return matchingBuses;
}

/**
 * Fetch real-time arrivals for a specific stop ID in Soria
 */
export async function fetchStopETAs(stopId, options = {}) {
  const { liveBuses = null } = options;
  const targetStop = SORIA_ALL_STOPS.find(s => String(s.id) === String(stopId));
  const targetLines = targetStop ? targetStop.lines.filter(l => l !== 'LC') : [];

  if (!targetStop || targetLines.length === 0) {
    return getFallbackETAs(stopId);
  }

  const now = new Date();
  const curMin = now.getHours() * 60 + now.getMinutes();

  // 1. REAL: Try querying the specific stopId directly
  try {
    const proxyEndpoint = `${getApiBaseUrl()}/api/eta?stopId=${encodeURIComponent(stopId)}`;
    const response = await fetch(proxyEndpoint);
    if (response.ok) {
      const data = await response.json();
      const rawTraffics = data.jsontraffics2 ? JSON.parse(data.jsontraffics2) : [];
      const filtered = rawTraffics.filter(b =>
        !b.desLocalCompany || b.desLocalCompany.toLowerCase().includes('soria')
      );

      if (filtered.length > 0) {
        const directBuses = [];
        filtered.forEach(b => {
          const lineCode = normalizeLineCode(b.desBusLine, b.idBusSAE);
          if (targetLines.includes(lineCode)) {
            const mins = b.minutesArrive ?? b.minutesRemaining;
            if (mins == null) return;
            directBuses.push(buildEtaRecord(b, lineCode, mins, curMin, 'direct'));
          }
        });

        if (directBuses.length > 0) {
          return directBuses;
        }
      }
    }
  } catch (error) {
    console.warn(`[TUSoria API] Direct stop ${stopId} query failed, trying interpolation...`, error);
  }

  // 2. INTERPOLATED: Progressive topological search
  // We will keep track of buses we found to avoid duplicates
  const interpolatedBuses = [];
  const foundBusIds = new Set();
  const globalInterpolationStart = Date.now();
  const GLOBAL_TIMEOUT_MS = 3500; // 3.5 seconds global timeout
  
  const fetchWithTimeout = async (url, ms) => {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), ms);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(id);
      return res;
    } catch (e) {
      clearTimeout(id);
      throw e;
    }
  };

  try {
    for (const lineCode of targetLines) {
      const topology = TOPOLOGY_MAP[lineCode];
      const lineSched = AVANZA_FULL_SCHEDULES[lineCode];
      if (!topology || !lineSched) continue;

      const soriaTargetStop = SORIA_ALL_STOPS.find(s => String(s.id) === String(stopId));
      let provTripIdx = -1;
      if (lineSched && soriaTargetStop) {
          const match = findMatchingStopInSchedule(lineSched.stops, soriaTargetStop);
          if (match) {
              const targetSchedIdx = lineSched.stops.indexOf(match);
              provTripIdx = findActiveTripIndexForStop(lineSched, targetSchedIdx, Date.now(), new Date());
          }
      }
      
      let provTopology = getEffectiveTopology(lineCode, provTripIdx, lineSched);

      let targetIndices = [];
      provTopology.forEach((s, idx) => {
        if (String(s.id) === String(stopId)) targetIndices.push(idx);
      });

      if (targetIndices.length === 0 && lineSched && soriaTargetStop) {
         const match = findMatchingStopInSchedule(lineSched.stops, soriaTargetStop);
         if (match) {
            const targetSchedIdx = lineSched.stops.indexOf(match);
            const altTripIdx = findActiveTripIndexForStop(lineSched, targetSchedIdx, Date.now(), new Date());
            if (altTripIdx !== -1 && altTripIdx !== provTripIdx) {
               provTripIdx = altTripIdx;
               provTopology = getEffectiveTopology(lineCode, provTripIdx, lineSched);
               provTopology.forEach((s, idx) => {
                 if (String(s.id) === String(stopId)) targetIndices.push(idx);
               });
            }
         }
      }

      for (const targetIdx of targetIndices) {
        for (let offset = 1; offset <= 6; offset++) {
          if (Date.now() - globalInterpolationStart > GLOBAL_TIMEOUT_MS) {
            console.warn(`[TUSoria API] Global interpolation timeout reached for ${stopId}`);
            break; 
          }

          let prevIdx = targetIdx - offset;
          if (prevIdx < 0) {
             if (lineCode === 'C' || lineCode === 'EX') {
                prevIdx = provTopology.length + prevIdx;
             } else {
                break;
             }
          }
          
          const prevStopId = provTopology[prevIdx]?.id;
          if (!prevStopId || BROKEN_STOPS_BLACKLIST.includes(String(prevStopId))) {
             continue; 
          }

          try {
            const anchorRes = await fetchWithTimeout(`${getApiBaseUrl()}/api/eta?stopId=${encodeURIComponent(prevStopId)}`, 1500);
            if (!anchorRes.ok) continue;
            const anchorData = await anchorRes.json();
            const rawAnchor = anchorData.jsontraffics2 ? JSON.parse(anchorData.jsontraffics2) : [];
            
            const validAnchorBuses = rawAnchor.filter(b => {
               if (b.desLocalCompany && !b.desLocalCompany.toLowerCase().includes('soria')) return false;
               const bLine = normalizeLineCode(b.desBusLine, b.idBusSAE);
               return bLine === lineCode;
            });

            if (validAnchorBuses.length > 0) {
               validAnchorBuses.forEach(b => {
                 const anchorMins = b.minutesArrive ?? b.minutesRemaining;
                 if (anchorMins == null) return;
                 
                 const busUniqueId = b.idBusSAE || b.idBus;
                 if (foundBusIds.has(busUniqueId)) return;
                 
                 let defTripIdx = provTripIdx;
                 const anchorSoriaStop = SORIA_ALL_STOPS.find(s => String(s.id) === String(prevStopId));
                 if (lineSched && anchorSoriaStop) {
                    const anchorMatch = findMatchingStopInSchedule(lineSched.stops, anchorSoriaStop);
                    if (anchorMatch) {
                       const anchorSchedIdx = lineSched.stops.indexOf(anchorMatch);
                       const realETA = Date.now() + anchorMins * 60000;
                       defTripIdx = findActiveTripIndexForStop(lineSched, anchorSchedIdx, realETA, new Date());
                    }
                 }
                 
                 if (defTripIdx === -1) return;
                 
                 const defTopology = getEffectiveTopology(lineCode, defTripIdx, lineSched);
                 const defTargetIdx = defTopology.findIndex(s => String(s.id) === String(stopId));
                 const defAnchorIdx = defTopology.findIndex(s => String(s.id) === String(prevStopId));
                 
                 if (defTargetIdx !== -1 && defAnchorIdx !== -1) {
                    const targetEta = interpolateEtaFromAnchor(b, defTargetIdx, defAnchorIdx, anchorMins, lineCode, defTopology);
                    if (targetEta !== null) {
                       interpolatedBuses.push(buildEtaRecord(b, lineCode, targetEta, curMin, 'interpolated'));
                       foundBusIds.add(busUniqueId);
                    }
                 }
               });
               
               break; 
            }
          } catch {
             console.warn(`[TUSoria API] Progressive anchor ${prevStopId} failed, trying next...`);
          }
        }
      }
    }
    
    if (interpolatedBuses.length > 0) {
      interpolatedBuses.sort((a, b) => a.minutesArrive - b.minutesArrive);
      return interpolatedBuses;
    }

  } catch (error) {
    console.warn('[TUSoria API] Interpolation fallback failed:', error);
  }

  // 3. GPS FALLBACK (If live buses exist but we couldn't interpolate)
  if (liveBuses && liveBuses.length > 0) {
    const fromLive = buildEtasFromLiveBuses(liveBuses, targetStop, targetLines);
    if (fromLive.length > 0) return fromLive;
  }

  // 4. SCHEDULED FALLBACK
  return getFallbackETAs(stopId);
}

/**
 * Fetch line GeoJSON geometry route
 */
export async function fetchLineGeometry(lineId) {
  const endpoint = `${BASE_URL}/detalle-linea?p_p_id=adoLinea_AdoLineaFechaPortlet_INSTANCE_sKbepqk8mA1e&p_p_lifecycle=2&p_p_state=normal&p_p_mode=view&p_p_cacheability=cacheLevelPage&_adoLinea_AdoLineaFechaPortlet_INSTANCE_sKbepqk8mA1e_cmd=getLineasMap`;

  const params = new URLSearchParams({
    "_adoLinea_AdoLineaFechaPortlet_INSTANCE_sKbepqk8mA1e_idBusLine": String(lineId)
  });

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: params.toString()
    });

    const data = await response.json();
    const det = JSON.parse(data.detalleLineaResponse || '{}');
    return {
      outTrip: det.outTrip || null,
      backTrip: det.backTrip || null
    };
  } catch (error) {
    console.warn(`[TUSoria API] Geometry fetch error for line ${lineId}:`, error);
    return null;
  }
}

/**
 * Fetch active service alerts
 */
export async function fetchServiceAlertsData({ signal } = {}) {
  const response = await fetch(`${getApiBaseUrl()}/api/alerts`, {
    cache: 'default',
    signal
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `No se pudieron cargar los avisos (${response.status}).`);
  if (!Array.isArray(data.alerts)) throw new Error('La respuesta de avisos no tiene un formato válido.');

  return {
    alerts: getActiveServiceAlerts(data.alerts),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    warning: typeof data.warning === 'string' ? data.warning : ''
  };
}

export async function fetchServiceAlerts() {
  const data = await fetchServiceAlertsData();
  return data.alerts;
}

export function isLineActiveToday(lineCode, date = new Date()) {
  const day = date.getDay();
  if (lineCode === 'C') return day === 0;
  if (lineCode === 'L1' || lineCode === 'L2' || lineCode === 'EX') return day >= 1 && day <= 6;
  if (lineCode === 'L3' || lineCode === 'L4' || lineCode === 'L4E') return day >= 1 && day <= 5;
  return true;
}

/**
 * Compute realistic stop-specific ETAs based on the exact lines serving the stop and schedule matrix
 */
export function getFallbackETAs(stopId) {
  const now = new Date();
  const hour = now.getHours();
  const currentMinutes = hour * 60 + now.getMinutes();

  if (hour >= 23 || hour < 7) {
    return [];
  }

  const stopObj = SORIA_ALL_STOPS.find(s => String(s.id) === String(stopId));
  if (!stopObj || !stopObj.lines || stopObj.lines.length === 0) {
    return [];
  }

  const results = [];

  stopObj.lines.forEach((lineCode, lIdx) => {
    if (lineCode === 'LC') return;
    if (!isLineActiveToday(lineCode, now)) return;

    const lineSched = AVANZA_FULL_SCHEDULES[lineCode];
    if (!lineSched || !lineSched.stops) return;

    const matchStop = findMatchingStopInSchedule(lineSched.stops, stopObj);
    if (!matchStop || !matchStop.tripTimes) return;

    let bestNext = null;
    let minDiff = Infinity;

    matchStop.tripTimes.forEach((tStr) => {
      if (!tStr) return;
      const [h, m] = tStr.split(':').map(Number);
      const tripMin = h * 60 + m;
      const diff = tripMin - currentMinutes;

      if (diff >= 0 && diff < minDiff) {
        minDiff = diff;
        bestNext = tStr;
      }
    });

    if (bestNext) {
      const arrHour = Math.floor((currentMinutes + minDiff) / 60) % 24;
      const arrMin = (currentMinutes + minDiff) % 60;
      const timeStr = `${String(arrHour).padStart(2, '0')}:${String(arrMin).padStart(2, '0')}`;

      results.push({
        idBusLine: `00${lIdx + 1}`,
        desBusLine: lineCode,
        idBus: `S-${100 + lIdx * 4 + 2}`,
        minutesArrive: minDiff,
        arrivalTime: timeStr,
        isLive: false,
        etaSource: 'scheduled',
        desDepartureBusStop: stopObj.name,
        desArrivalBusStop: getDefaultDestination(lineCode)
      });
    }
  });

  results.sort((a, b) => a.minutesArrive - b.minutesArrive);
  return results;
}

export function normalizeLineCode(rawLine, rawSae) {
  const sae = (rawSae || '').trim().toUpperCase();
  const line = (rawLine || '').trim().toUpperCase();

  if (sae === 'L1' || sae === '001' || sae === '1') return 'L1';
  if (sae === 'L2' || sae === '002' || sae === '2') return 'L2';
  if (sae === 'L3' || sae === '003' || sae === '3') return 'L3';
  if (sae === 'L4E' || sae === '012') return 'L4E';
  if (sae === 'L4' || sae === '004' || sae === '4') return 'L4';
  if (sae === 'C' || sae === '008') return 'C';
  if (sae === 'EX' || sae === '009') return 'EX';

  if (sae.startsWith('L')) return sae;

  if (line.includes('L3') || line.includes('L-3')) return 'L3';
  if (line.includes('L2') || line.includes('L-2') || line.includes('POLÍGONO') || line.includes('POLIGONO') || line.includes('BARRIADA')) return 'L2';
  if (line.includes('L4E') || line.includes('BARRIO DE LAS CASAS')) return 'L4E';
  if (line.includes('L4') || line.includes('L-4')) return 'L4';
  if (line.includes('CIRCULAR')) return 'C';
  if (line.includes('EXPRÉS') || line.includes('EXPRES')) return 'EX';
  if (line.includes('L1') || line.includes('L-1') || line.includes('PAJARITOS')) return 'L1';

  if (/^\d+$/.test(sae)) return `L${parseInt(sae, 10)}`;

  return 'L1';
}

export async function getAllLiveBuses({ signal } = {}) {
  const busesList = [];
  const responses = await Promise.allSettled(
    HUB_STOP_IDS.map(async id => {
      const response = await fetch(`${getApiBaseUrl()}/api/eta?stopId=${encodeURIComponent(id)}`, { signal });
      if (!response.ok) throw new Error(`ETA hub ${id} returned HTTP ${response.status}`);
      return response.json();
    })
  );

  if (signal?.aborted) {
    const abortError = new Error('La consulta de datos en vivo se ha cancelado.');
    abortError.name = 'AbortError';
    throw abortError;
  }

  let successfulResponses = 0;
  responses.forEach((result, hubIdx) => {
    const sourceHubId = HUB_STOP_IDS[hubIdx];
    if (result.status !== 'fulfilled' || typeof result.value?.jsontraffics2 !== 'string') return;

    try {
      const traffics = JSON.parse(result.value.jsontraffics2);
      if (!Array.isArray(traffics)) return;
      successfulResponses += 1;
      traffics.forEach(bus => {
        if (!bus || typeof bus !== 'object') return;
        const company = typeof bus.desLocalCompany === 'string' ? bus.desLocalCompany.toLowerCase() : '';
        const lat = Number.parseFloat(bus.latitude);
        const lng = Number.parseFloat(bus.longitude);
        if (
          (company === '' || company.includes('soria')) &&
          Number.isFinite(lat) && Number.isFinite(lng) &&
          lat !== 0 && lng !== 0
        ) {
          const lineCode = normalizeLineCode(bus.desBusLine, bus.idBusSAE);
          const rawId = bus.idBus && String(bus.idBus).trim() !== '0' ? String(bus.idBus).trim() : null;
          const hubMinutes = bus.minutesArrive ?? bus.minutesRemaining ?? null;

          const existing = busesList.find(item => {
            if (rawId && item.rawId === rawId) return true;
            if (item.line === lineCode) {
              const dLat = item.lat - lat;
              const dLng = item.lng - lng;
              return (dLat * dLat + dLng * dLng) < 0.000001;
            }
            return false;
          });

          if (existing) {
            existing.lat = lat;
            existing.lng = lng;
            if (hubMinutes != null) {
              existing.hubMinutes = hubMinutes;
              existing.minutes = hubMinutes;
            }
            existing.sourceHubId = sourceHubId;
          } else {
            const vehicleKey = rawId ? `BUS-${rawId}` : `BUS-${lineCode}-${lat.toFixed(3)}-${lng.toFixed(3)}`;
            busesList.push({
              id: vehicleKey,
              rawId,
              line: lineCode,
              lat,
              lng,
              minutes: hubMinutes,
              hubMinutes,
              sourceHubId,
              isLive: true
            });
          }
        }
      });
    } catch (error) {
      console.warn(`[TUSoria API] Error parsing live bus payload from hub ${sourceHubId}:`, error);
    }
  });

  if (successfulResponses === 0) {
    throw new Error('No se pudo consultar ningún punto de referencia del servicio en vivo.');
  }
  return busesList;
}
