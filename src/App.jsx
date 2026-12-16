import React, { useCallback, useEffect, useState } from 'react';
import SearchBar from './components/SearchBar';
import Header from './components/Header';
import NavigationTabs from './components/NavigationTabs';
import MapView from './components/MapView';
import LinesView from './components/LinesView';
import AlertsView from './components/AlertsView';
import StopDetailModal from './components/StopDetailModal';
import RouteResultsDrawer from './components/RouteResultsDrawer';
import { LiveDataProvider } from './context/LiveDataContext';
import { useLiveData } from './context/useLiveData.js';
import { fetchServiceAlertsData } from './services/avanzaApi';
import { getActiveServiceAlerts } from './utils/serviceAlerts';

const ALERTS_CACHE_KEY = 'tusoria:public-alerts:v1';
const ALERTS_REFRESH_MS = 120_000;
const GPS_LOCATION_MAX_AGE_MS = 5 * 60 * 1000;

function readCachedAlerts() {
  try {
    const cached = JSON.parse(window.localStorage.getItem(ALERTS_CACHE_KEY) || 'null');
    if (!cached || !Array.isArray(cached.alerts)) return null;
    return {
      alerts: getActiveServiceAlerts(cached.alerts),
      updatedAt: typeof cached.updatedAt === 'string' ? cached.updatedAt : null,
      receivedAt: Number.isFinite(cached.receivedAt) ? cached.receivedAt : null
    };
  } catch {
    return null;
  }
}

function AppExperience({ activeTab, setActiveTab }) {
  const [serviceAlertsData, setServiceAlertsData] = useState(() => {
    const cached = readCachedAlerts();
    return {
      ...(cached || { alerts: [], updatedAt: null, receivedAt: null }),
      loading: true,
      error: cached?.alerts.length ? 'Mostrando el último estado guardado mientras se actualizan los avisos.' : ''
    };
  });
  const alerts = getActiveServiceAlerts(serviceAlertsData.alerts);
  const [selectedStop, setSelectedStop] = useState(null);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [activeRouteOnMap, setActiveRouteOnMap] = useState(null);
  const [calculatedRoutes, setCalculatedRoutes] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [geoPermission, setGeoPermission] = useState('idle');
  const { liveBuses, lastUpdated, isLoading, error: liveError, isStale, isDead } = useLiveData();

  useEffect(() => {
    if (!userLocation?.updatedAt) return undefined;
    const capturedTimestamp = userLocation.updatedAt;
    const removeExpiredLocation = () => {
      if (Date.now() - capturedTimestamp >= GPS_LOCATION_MAX_AGE_MS) {
        setUserLocation(current => current?.updatedAt === capturedTimestamp ? null : current);
      }
    };
    const expirationId = window.setTimeout(
      removeExpiredLocation,
      Math.max(0, GPS_LOCATION_MAX_AGE_MS - (Date.now() - capturedTimestamp))
    );
    document.addEventListener('visibilitychange', removeExpiredLocation);
    return () => {
      window.clearTimeout(expirationId);
      document.removeEventListener('visibilitychange', removeExpiredLocation);
    };
  }, [userLocation]);

  useEffect(() => {
    let mounted = true;
    let requestController = null;

    const refreshAlerts = async () => {
      if (document.visibilityState === 'hidden') return;
      requestController?.abort();
      requestController = new AbortController();
      try {
        const data = await fetchServiceAlertsData({ signal: requestController.signal });
        if (!mounted) return;
        const receivedAt = Date.now();
        const next = { ...data, loading: false, error: data.warning || '', receivedAt };
        setServiceAlertsData(next);
        try {
          window.localStorage.setItem(ALERTS_CACHE_KEY, JSON.stringify({
            alerts: data.alerts,
            updatedAt: data.updatedAt,
            receivedAt
          }));
        } catch {
          // Storage can be unavailable in private browsing or embedded web views.
        }
      } catch (requestError) {
        if (!mounted || requestError.name === 'AbortError') return;
        setServiceAlertsData(current => ({
          ...current,
          loading: false,
          error: requestError.message || 'No se pudieron cargar los avisos.'
        }));
      }
    };

    refreshAlerts();
    const intervalId = window.setInterval(refreshAlerts, ALERTS_REFRESH_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshAlerts();
      else requestController?.abort();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      mounted = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      requestController?.abort();
    };
  }, []);

  const requestLocation = useCallback(() => new Promise((resolve) => {
    setUserLocation(null);
    setGeoPermission('requesting');

    if (!navigator.geolocation) {
      setGeoPermission('unavailable');
      resolve(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        const location = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          updatedAt: Date.now()
        };
        setUserLocation(location);
        setGeoPermission('granted');
        resolve(location);
      },
      geolocationError => {
        setUserLocation(null);
        setGeoPermission(geolocationError.code === 1 ? 'denied' : 'error');
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  }), []);

  const handleSelectLocation = useCallback((item) => {
    setSelectedTarget(item);
    if (item && (item.type === 'stop' || Array.isArray(item.lines))) {
      setSelectedStop(item);
    } else {
      setSelectedStop(null);
    }
    setActiveTab('map');
  }, [setActiveTab]);

  const handleShowRouteOnMap = useCallback((route) => {
    setActiveRouteOnMap(route);
    setActiveTab('map');
  }, [setActiveTab]);

  const handleResetSearch = useCallback(() => {
    setCalculatedRoutes(null);
    setActiveRouteOnMap(null);
    setSelectedTarget(null);
    setSelectedStop(null);
  }, []);

  return (
    <div className="app-shell">
      <Header
        activeTab={activeTab}
        alertsCount={alerts.length}
        onOpenAlerts={() => setActiveTab('alerts')}
        liveStatus={{ liveBuses, lastUpdated, isLoading, error: liveError, isStale, isDead }}
      />

      {activeTab === 'map' && (
        <SearchBar
          userLocation={userLocation}
          geoPermission={geoPermission}
          onRequestLocation={requestLocation}
          onSelectStop={handleSelectLocation}
          onRoutesFound={routes => setCalculatedRoutes(routes.length ? routes : null)}
          onResetSearch={handleResetSearch}
        />
      )}

      <main className={`main-content ${activeTab === 'map' ? 'main-content-map' : 'main-content-page'}`}>
        {activeTab === 'map' && (
          <MapView
            onSelectStop={handleSelectLocation}
            activeRoute={activeRouteOnMap}
            userLocation={userLocation}
            selectedTarget={selectedTarget}
            selectedStop={selectedStop}
          />
        )}
        {activeTab === 'lines' && (
          <section className="view-panel" aria-label="Líneas y horarios">
            <LinesView onSelectStop={handleSelectLocation} />
          </section>
        )}
        {activeTab === 'alerts' && (
          <section className="view-panel" aria-label="Avisos del servicio">
            <AlertsView
              alerts={alerts}
              updatedAt={serviceAlertsData.updatedAt}
              receivedAt={serviceAlertsData.receivedAt}
              loading={serviceAlertsData.loading}
              error={serviceAlertsData.error}
            />
          </section>
        )}
      </main>

      {calculatedRoutes && (
        <RouteResultsDrawer
          routes={calculatedRoutes}
          onClose={() => setCalculatedRoutes(null)}
          onShowOnMap={handleShowRouteOnMap}
        />
      )}

      {selectedStop && (
        <StopDetailModal
          stop={selectedStop}
          onClose={() => setSelectedStop(null)}
        />
      )}

      <NavigationTabs
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          if (tab !== 'map') setActiveRouteOnMap(null);
        }}
        alertsCount={alerts.length}
      />
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('map');
  return (
    <LiveDataProvider enabled={activeTab === 'map'}>
      <AppExperience activeTab={activeTab} setActiveTab={setActiveTab} />
    </LiveDataProvider>
  );
}
