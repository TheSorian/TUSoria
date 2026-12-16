import https from 'https';
import tls from 'tls';
import fs from 'fs';
import path from 'path';

const memoryCache = new Map();
const inFlightRequests = new Map();
const CACHE_TTL_MS = 20_000;
const MAX_CACHE_SIZE = 500;
const CACHE_CONTROL = 'public, max-age=20, s-maxage=20, stale-while-revalidate=60';
const UPSTREAM_TIMEOUT_MS = 9_000;

function enforceCacheLimit() {
  if (memoryCache.size <= MAX_CACHE_SIZE) return;
  const now = Date.now();
  for (const [key, value] of memoryCache.entries()) {
    if (now - value.timestamp >= CACHE_TTL_MS) memoryCache.delete(key);
  }
  if (memoryCache.size > MAX_CACHE_SIZE) {
    const entries = Array.from(memoryCache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp);
    entries.slice(0, memoryCache.size - MAX_CACHE_SIZE).forEach(([key]) => memoryCache.delete(key));
  }
}

let avanzaHttpsAgent = null;
function getAvanzaAgent() {
  if (!avanzaHttpsAgent) {
    const certPath = path.join(process.cwd(), 'certs', 'sectigo-ov-r36.pem');
    const extraCa = fs.readFileSync(certPath, 'utf8');
    avanzaHttpsAgent = new https.Agent({
      ca: [...tls.rootCertificates, extraCa],
      rejectUnauthorized: true
    });
  }
  return avanzaHttpsAgent;
}

function fetchAvanza(endpoint, options) {
  return new Promise((resolve, reject) => {
    const req = https.request(endpoint, options, (res) => {
      let rawText = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { rawText += chunk; });
      res.on('end', () => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          text: async () => rawText
        });
      });
    });

    req.on('error', reject);
    req.setTimeout?.(UPSTREAM_TIMEOUT_MS, () => {
      req.destroy?.(new Error('Avanza request timed out'));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

function setPublicResponseHeaders(res, cacheStatus, cacheControl = CACHE_CONTROL) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Cache-Status', cacheStatus);
}

function sendJson(res, statusCode, data, { cacheStatus = 'BYPASS', cacheControl = 'no-store' } = {}) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Cache-Status', cacheStatus);
  return res.status(statusCode).json(data);
}

async function fetchStopData(stopId) {
  const endpoint = 'https://soria.avanzagrupo.com/detalleparada?p_p_id=adoParadaFecha_AdoParadaFechaPortlet_INSTANCE_cjPafX1mEmsC&p_p_lifecycle=2&p_p_state=normal&p_p_mode=view&p_p_cacheability=cacheLevelPage&_adoParadaFecha_AdoParadaFechaPortlet_INSTANCE_cjPafX1mEmsC_cmd=getETAS';
  const bodyData = new URLSearchParams({
    _adoParadaFecha_AdoParadaFechaPortlet_INSTANCE_cjPafX1mEmsC_busStopID: String(stopId)
  }).toString();

  const response = await fetchAvanza(endpoint, {
    method: 'POST',
    agent: getAvanzaAgent(),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TUSoria/1.0',
      'Content-Length': Buffer.byteLength(bodyData)
    },
    body: bodyData
  });

  if (!response.ok) {
    const error = new Error(`Avanza server returned HTTP ${response.status}`);
    error.statusCode = response.status;
    throw error;
  }

  const rawText = await response.text();
  if (!rawText || rawText.trim() === '') {
    return { data: { jsontraffics2: '[]' }, cacheStatus: 'MISS-FETCHED-EMPTY' };
  }

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    const error = new Error('Avanza server returned invalid JSON');
    error.statusCode = 502;
    throw error;
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) data = { jsontraffics2: '[]' };
  if (typeof data.jsontraffics2 !== 'string') data.jsontraffics2 = '[]';
  return { data, cacheStatus: 'MISS-FETCHED' };
}

function sendExpiredFallback(res, cached, reason) {
  if (cached) {
    console.warn(`[API ETA] serving stale cache after ${reason}`);
    return sendJson(res, 200, cached.data, {
      cacheStatus: 'EXPIRED-FALLBACK',
      cacheControl: 'no-store'
    });
  }
  const statusCode = reason.statusCode || 502;
  const message = reason.statusCode && reason.statusCode !== 502
    ? `Avanza server returned HTTP ${reason.statusCode}`
    : reason.message === 'Avanza server returned invalid JSON'
      ? reason.message
      : 'Failed to reach Avanza server';
  return sendJson(res, statusCode, { error: message }, { cacheStatus: 'MISS-ERROR' });
}

export default async function handler(req, res) {
  const stopId = req.query?.stopId;
  if (!stopId || typeof stopId !== 'string' || !/^[a-zA-Z0-9_]+$/.test(stopId)) {
    console.warn(`[API ETA] invalid stopId: ${stopId}`);
    return sendJson(res, 400, { error: 'invalid stopId parameter' });
  }

  const now = Date.now();
  const cached = memoryCache.get(stopId);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    setPublicResponseHeaders(res, 'HIT-MEMORY');
    return res.status(200).json(cached.data);
  }

  let pending = inFlightRequests.get(stopId);
  const joinedInFlight = Boolean(pending);
  if (!pending) {
    pending = (async () => {
      const result = await fetchStopData(stopId);
      memoryCache.set(stopId, { timestamp: Date.now(), data: result.data });
      enforceCacheLimit();
      return result;
    })();
    inFlightRequests.set(stopId, pending);
  }

  try {
    const result = await pending;
    const cacheStatus = cached ? 'MISS-REFRESHED' : joinedInFlight ? 'HIT-INFLIGHT' : result.cacheStatus;
    setPublicResponseHeaders(res, cacheStatus);
    return res.status(200).json(result.data);
  } catch (error) {
    if (error.statusCode === 502 && error.message === 'Avanza server returned invalid JSON') {
      console.error(`[API ETA] upstream invalid JSON for stopId: ${stopId}`);
    } else if (error.statusCode) {
      console.error(`[API ETA] upstream HTTP error: ${error.statusCode} for stopId: ${stopId}`);
    } else {
      console.error(`[API ETA] network error querying Avanza for stopId: ${stopId} - ${error.message}`);
    }
    return sendExpiredFallback(res, cached, error);
  } finally {
    if (inFlightRequests.get(stopId) === pending) inFlightRequests.delete(stopId);
  }
}
