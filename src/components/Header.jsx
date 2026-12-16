import React, { useEffect, useState } from 'react';
import { Bell, BusFront, CircleAlert, Download, Radio } from 'lucide-react';

function formatRelativeTime(timestamp) {
  if (!timestamp) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'actualizado ahora';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `actualizado hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `actualizado hace ${hours} h`;
}

function getStatus(liveStatus) {
  if (liveStatus.isLoading && !liveStatus.lastUpdated) return { label: 'Conectando', tone: 'loading' };
  if (liveStatus.error && !liveStatus.lastUpdated) return { label: 'Sin conexión', tone: 'offline' };
  if (liveStatus.isDead) return { label: 'Datos en pausa', tone: 'offline' };
  if (liveStatus.error) return { label: 'Datos guardados', tone: 'warning' };
  if (liveStatus.isStale) return { label: 'Datos desactualizados', tone: 'warning' };
  return { label: 'Servicio en línea', tone: 'online' };
}

export default function Header({ activeTab, alertsCount = 0, onOpenAlerts, liveStatus = {} }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const status = getStatus(liveStatus);
  const relativeTime = formatRelativeTime(liveStatus.lastUpdated);

  useEffect(() => {
    const handler = event => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    setDeferredPrompt(null);
  };

  return (
    <header className="app-header">
      <a className="brand" href="/" aria-label="TUSoria, inicio">
        <span className="brand-icon"><BusFront size={22} strokeWidth={2.25} aria-hidden="true" /></span>
        <span className="brand-text">
          <strong>TUSoria</strong>
          <span>Transporte urbano de Soria</span>
        </span>
      </a>

      <div className="header-context" aria-live="polite">
        <span className={`service-status status-${status.tone}`} role="status" aria-label={status.label} title={status.label}>
          {status.tone === 'warning' || status.tone === 'offline'
            ? <CircleAlert size={15} aria-hidden="true" />
            : <Radio size={15} aria-hidden="true" />}
          <span>{status.label}</span>
        </span>
        {relativeTime && <span className="header-updated">{relativeTime}</span>}
        {liveStatus.error && <span className="header-error-message">No se pudo actualizar el mapa en vivo.</span>}
      </div>

      <div className="header-actions">
        {deferredPrompt && (
          <button type="button" className="header-install-button" onClick={handleInstall}>
            <Download size={16} aria-hidden="true" />
            <span>Instalar</span>
          </button>
        )}
        <button
          type="button"
          className={`header-alerts-button ${activeTab === 'alerts' ? 'active' : ''}`}
          onClick={onOpenAlerts}
          aria-label={alertsCount ? `${alertsCount} avisos del servicio` : 'Avisos del servicio'}
        >
          <Bell size={17} aria-hidden="true" />
          <span className="header-alerts-label">Avisos</span>
          {alertsCount > 0 && <span className="header-alert-count">{alertsCount}</span>}
        </button>
      </div>
    </header>
  );
}
