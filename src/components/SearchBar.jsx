import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  BusFront,
  CalendarDays,
  Clock3,
  Compass,
  LoaderCircle,
  MapPin,
  Navigation,
  Route,
  Search,
  X
} from 'lucide-react';
import { geocodeQuery, getAutocompleteSuggestions, planAddressRoute } from '../services/routePlanner';
import { useLiveData } from '../context/useLiveData.js';

const LOCATION_MAX_AGE_MS = 5 * 60 * 1000;

function getInitialTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getSuggestionIcon(item) {
  if (item.type === 'stop') return <BusFront size={18} aria-hidden="true" />;
  if (item.type === 'place') return <MapPin size={18} aria-hidden="true" />;
  return <Compass size={18} aria-hidden="true" />;
}

function isFreshLocation(location) {
  return Boolean(
    location && Number.isFinite(location.lat) && Number.isFinite(location.lng) &&
    Number.isFinite(location.updatedAt) && Date.now() - location.updatedAt <= LOCATION_MAX_AGE_MS
  );
}

export default function SearchBar({
  onSelectStop,
  onRoutesFound,
  onResetSearch,
  userLocation,
  onRequestLocation,
  geoPermission = 'idle'
}) {
  const [mode, setMode] = useState('stop');
  const [stopQuery, setStopQuery] = useState('');
  const [originQuery, setOriginQuery] = useState('');
  const [destinationQuery, setDestinationQuery] = useState('');
  const [originSelection, setOriginSelection] = useState(null);
  const [destinationSelection, setDestinationSelection] = useState(null);
  const [activeField, setActiveField] = useState('stop');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isSearchingRoute, setIsSearchingRoute] = useState(false);
  const [isRequestingLocation, setIsRequestingLocation] = useState(false);
  const [error, setError] = useState('');
  const [timeMode, setTimeMode] = useState('now');
  const [timeValue, setTimeValue] = useState(getInitialTime);
  const [dayOption, setDayOption] = useState('today');

  const containerRef = useRef(null);
  const requestSequence = useRef(0);
  const { getStopETAs } = useLiveData();

  const activeQuery = activeField === 'stop'
    ? stopQuery
    : activeField === 'origin'
      ? originQuery
      : destinationQuery;

  useEffect(() => {
    const query = activeQuery.trim();
    const sequence = ++requestSequence.current;
    if (query.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      setIsLoadingSuggestions(false);
      return undefined;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(async () => {
      setIsLoadingSuggestions(true);
      try {
        const items = await getAutocompleteSuggestions(query);
        if (!cancelled && sequence === requestSequence.current) {
          setSuggestions(items);
          setShowSuggestions(true);
        }
      } catch {
        if (!cancelled && sequence === requestSequence.current) {
          setSuggestions([]);
          setShowSuggestions(true);
        }
      } finally {
        if (!cancelled && sequence === requestSequence.current) setIsLoadingSuggestions(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [activeQuery]);

  useEffect(() => {
    function handlePointerDown(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const changeMode = (nextMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setError('');
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveField(nextMode === 'stop' ? 'stop' : 'destination');
  };

  const handleInputChange = (value, field) => {
    setError('');
    setActiveField(field);
    setShowSuggestions(true);

    if (field === 'stop') {
      setStopQuery(value);
      return;
    }
    if (field === 'origin') {
      setOriginQuery(value);
      setOriginSelection(null);
      return;
    }
    setDestinationQuery(value);
    setDestinationSelection(null);
  };

  const handleSelectSuggestion = async (item) => {
    setShowSuggestions(false);
    setError('');
    if (activeField === 'stop') {
      setStopQuery(item.name);
      if (Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)) && !(Number(item.lat) === 0 && Number(item.lng) === 0)) {
        onSelectStop?.(item);
        return;
      }
      try {
        const locatedItem = await geocodeQuery(item);
        if (!locatedItem) {
          setError('No se pudo localizar este lugar. Prueba otra búsqueda o selecciona una parada con ubicación.');
          return;
        }
        onSelectStop?.({ ...item, ...locatedItem });
      } catch {
        setError('No se pudo localizar este lugar. Prueba otra búsqueda o selecciona una parada con ubicación.');
      }
      return;
    }
    if (activeField === 'origin') {
      setOriginQuery(item.name);
      setOriginSelection(item);
      return;
    }
    setDestinationQuery(item.name);
    setDestinationSelection(item);
  };

  const handleRequestLocation = async () => {
    if (!onRequestLocation || isRequestingLocation) return;
    setError('');
    setIsRequestingLocation(true);
    setOriginSelection(null);
    try {
      const location = await onRequestLocation();
      if (!location) {
        setError(geoPermission === 'denied'
          ? 'No se concedió permiso de ubicación. Puedes escribir el origen manualmente.'
          : 'No se pudo obtener una ubicación reciente. Puedes escribir el origen manualmente.');
        return;
      }
      const selection = { ...location, name: 'Mi ubicación actual', source: 'gps' };
      setOriginSelection(selection);
      setOriginQuery(selection.name);
      setActiveField('origin');
      setShowSuggestions(false);
    } catch {
      setError('No se pudo obtener una ubicación reciente. Puedes escribir el origen manualmente.');
    } finally {
      setIsRequestingLocation(false);
    }
  };

  const handleSwapLocations = () => {
    setOriginQuery(destinationQuery);
    setDestinationQuery(originQuery);
    setOriginSelection(destinationSelection);
    setDestinationSelection(originSelection);
    setError('');
  };

  const handleRouteSearch = async (event) => {
    event.preventDefault();
    setError('');
    setShowSuggestions(false);

    const destination = destinationSelection || destinationQuery.trim();
    if (!destination || (typeof destination === 'string' && !destination.trim())) {
      setError('Indica un destino para buscar el trayecto.');
      return;
    }

    let origin = originSelection || originQuery.trim();
    if (!origin && isFreshLocation(userLocation)) {
      origin = { ...userLocation, name: 'Mi ubicación actual', source: 'gps' };
    }
    if (!origin) {
      setError('Indica un origen o usa «Mi ubicación» para obtener uno reciente.');
      return;
    }
    if (typeof origin === 'object' && origin.source === 'gps' && !isFreshLocation(origin)) {
      setOriginSelection(null);
      setOriginQuery('');
      setError('La ubicación ha caducado. Vuelve a solicitarla antes de planificar.');
      return;
    }

    setIsSearchingRoute(true);
    const targetDate = new Date();
    if (timeMode !== 'now' && dayOption === 'tomorrow') targetDate.setDate(targetDate.getDate() + 1);
    if (timeMode !== 'now') {
      const [hours, minutes] = timeValue.split(':').map(Number);
      targetDate.setHours(hours, minutes, 0, 0);
    }

    try {
      const routes = await planAddressRoute(
        origin,
        destination,
        isFreshLocation(userLocation) ? userLocation : null,
        getStopETAs,
        { mode: timeMode, timeStr: timeMode === 'now' ? '' : timeValue, targetDate }
      );
      if (!routes?.length) {
        setError('No se encontró una ruta en autobús para ese trayecto y horario. Prueba otras direcciones o consulta las líneas.');
      } else {
        onRoutesFound?.(routes);
      }
    } catch (routeError) {
      setError(routeError.message || 'No se pudo calcular la ruta. Comprueba las direcciones e inténtalo de nuevo.');
    } finally {
      setIsSearchingRoute(false);
    }
  };

  const handleClearStop = () => {
    setStopQuery('');
    setError('');
    setSuggestions([]);
    setShowSuggestions(false);
    onResetSearch?.();
  };

  const canUseRecentLocation = isFreshLocation(userLocation);

  return (
    <section className="search-bar-wrapper" aria-label="Búsqueda de transporte" ref={containerRef}>
      <div className="search-bar-card">
        <div className="search-card-heading">
          <div>
            <p className="search-eyebrow">Tu viaje por Soria</p>
            <h2>{mode === 'stop' ? '¿Qué parada buscas?' : 'Planifica tu trayecto'}</h2>
          </div>
          <div className="search-mode-switch" role="group" aria-label="Tipo de búsqueda">
            <button
              type="button"
              className={mode === 'stop' ? 'active' : ''}
              aria-pressed={mode === 'stop'}
              onClick={() => changeMode('stop')}
            >
              <Search size={16} aria-hidden="true" />
              <span>Parada</span>
            </button>
            <button
              type="button"
              className={mode === 'route' ? 'active' : ''}
              aria-pressed={mode === 'route'}
              onClick={() => changeMode('route')}
            >
              <Route size={16} aria-hidden="true" />
              <span>Ruta</span>
            </button>
          </div>
        </div>

        {mode === 'stop' ? (
          <div className="stop-search-field">
            <Search size={19} aria-hidden="true" className="field-leading-icon" />
            <input
              type="search"
              className="search-input"
              value={stopQuery}
              onChange={(event) => handleInputChange(event.target.value, 'stop')}
              onFocus={() => { setActiveField('stop'); if (stopQuery.trim().length >= 2) setShowSuggestions(true); }}
              placeholder="Nombre de parada, calle o lugar"
              aria-label="Buscar parada, calle o lugar"
              aria-autocomplete="list"
              aria-expanded={showSuggestions && activeField === 'stop'}
              aria-controls="tusoria-search-suggestions"
              autoComplete="off"
            />
            {stopQuery ? (
              <button type="button" className="field-icon-button" onClick={handleClearStop} aria-label="Limpiar búsqueda">
                <X size={17} aria-hidden="true" />
              </button>
            ) : (
              <span className="search-field-hint">Paradas · lugares</span>
            )}
          </div>
        ) : (
          <form className="route-search-form" onSubmit={handleRouteSearch}>
            <div className="route-fields">
              <div className="route-field-group">
                <label className="route-field-label" htmlFor="route-origin">Desde</label>
                <div className="route-input-wrap">
                  <span className="route-point route-point-origin" aria-hidden="true" />
                  <input
                    id="route-origin"
                    type="search"
                    className="search-input"
                    value={originQuery}
                    onChange={(event) => handleInputChange(event.target.value, 'origin')}
                    onFocus={() => { setActiveField('origin'); if (originQuery.trim().length >= 2) setShowSuggestions(true); }}
                    placeholder="Dirección o parada de origen"
                    aria-autocomplete="list"
                    aria-expanded={showSuggestions && activeField === 'origin'}
                    aria-controls="tusoria-search-suggestions"
                    autoComplete="off"
                  />
                  {originQuery && (
                    <button type="button" className="field-icon-button" onClick={() => { setOriginQuery(''); setOriginSelection(null); }} aria-label="Borrar origen">
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="location-button"
                  onClick={handleRequestLocation}
                  disabled={isRequestingLocation}
                  aria-label="Usar mi ubicación actual como origen"
                >
                  {isRequestingLocation ? <LoaderCircle size={15} className="spinner" aria-hidden="true" /> : <Navigation size={15} aria-hidden="true" />}
                  <span>{isRequestingLocation ? 'Obteniendo ubicación…' : 'Mi ubicación'}</span>
                  {canUseRecentLocation && <span className="location-fresh-dot" aria-label="Ubicación reciente" />}
                </button>
              </div>

              <button type="button" className="swap-locations-button" onClick={handleSwapLocations} aria-label="Intercambiar origen y destino" title="Intercambiar origen y destino">
                <ArrowDownUp size={17} aria-hidden="true" />
              </button>

              <div className="route-field-group">
                <label className="route-field-label" htmlFor="route-destination">Hasta</label>
                <div className="route-input-wrap">
                  <span className="route-point route-point-destination" aria-hidden="true" />
                  <input
                    id="route-destination"
                    type="search"
                    className="search-input"
                    value={destinationQuery}
                    onChange={(event) => handleInputChange(event.target.value, 'destination')}
                    onFocus={() => { setActiveField('destination'); if (destinationQuery.trim().length >= 2) setShowSuggestions(true); }}
                    placeholder="Dirección, parada o lugar de destino"
                    aria-autocomplete="list"
                    aria-expanded={showSuggestions && activeField === 'destination'}
                    aria-controls="tusoria-search-suggestions"
                    autoComplete="off"
                  />
                  {destinationQuery && (
                    <button type="button" className="field-icon-button" onClick={() => { setDestinationQuery(''); setDestinationSelection(null); }} aria-label="Borrar destino">
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="route-search-options">
              <div className="time-mode-switch" role="group" aria-label="Horario del trayecto">
                <button type="button" className={timeMode === 'now' ? 'active' : ''} aria-pressed={timeMode === 'now'} onClick={() => setTimeMode('now')}>
                  <Clock3 size={15} aria-hidden="true" /> Ahora
                </button>
                <button type="button" className={timeMode === 'depart_at' ? 'active' : ''} aria-pressed={timeMode === 'depart_at'} onClick={() => setTimeMode('depart_at')}>
                  Salir a
                </button>
                <button type="button" className={timeMode === 'arrive_by' ? 'active' : ''} aria-pressed={timeMode === 'arrive_by'} onClick={() => setTimeMode('arrive_by')}>
                  Llegar a
                </button>
              </div>

              {timeMode !== 'now' && (
                <div className="custom-time-fields">
                  <label className="sr-only" htmlFor="route-time">Hora del trayecto</label>
                  <input id="route-time" className="input time-input" type="time" value={timeValue} onChange={(event) => setTimeValue(event.target.value)} />
                  <label className="sr-only" htmlFor="route-day">Día del trayecto</label>
                  <select id="route-day" className="input day-input" value={dayOption} onChange={(event) => setDayOption(event.target.value)}>
                    <option value="today">Hoy</option>
                    <option value="tomorrow">Mañana</option>
                  </select>
                  <CalendarDays size={16} aria-hidden="true" className="time-calendar-icon" />
                </div>
              )}

              <button type="submit" className="btn btn-primary route-submit-button" disabled={isSearchingRoute || !destinationQuery.trim()}>
                {isSearchingRoute ? <LoaderCircle size={17} className="spinner" aria-hidden="true" /> : <Route size={17} aria-hidden="true" />}
                <span>{isSearchingRoute ? 'Buscando ruta…' : 'Buscar trayecto'}</span>
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="search-feedback search-feedback-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {mode === 'stop' && geoPermission === 'denied' && (
          <p className="search-helper">La ubicación está desactivada. Puedes buscar cualquier parada sin usar el GPS.</p>
        )}
      </div>

      {showSuggestions && (
        <div id="tusoria-search-suggestions" className="autocomplete-dropdown" role="listbox" aria-label="Sugerencias de búsqueda">
          {isLoadingSuggestions ? (
            <div className="autocomplete-state" role="status"><LoaderCircle size={17} className="spinner" aria-hidden="true" /> Buscando coincidencias…</div>
          ) : suggestions.length > 0 ? suggestions.map((item) => (
            <button
              key={item.id}
              type="button"
              className="autocomplete-item"
              role="option"
              aria-selected="false"
              onClick={() => handleSelectSuggestion(item)}
            >
              <span className="autocomplete-icon">{getSuggestionIcon(item)}</span>
              <span className="autocomplete-copy">
                <span className="autocomplete-title">{item.name}</span>
                <span className="autocomplete-subtitle">{item.subtitle}</span>
              </span>
              <span className="autocomplete-action">Seleccionar</span>
            </button>
          )) : (
            <div className="autocomplete-state">No encontramos coincidencias. Prueba con otra búsqueda.</div>
          )}
        </div>
      )}

      {mode === 'route' && !originQuery && isFreshLocation(userLocation) && (
        <p className="search-helper route-location-hint">
          <MapPin size={14} aria-hidden="true" /> Se usará tu ubicación solicitada hace menos de 5 minutos.
        </p>
      )}
    </section>
  );
}
