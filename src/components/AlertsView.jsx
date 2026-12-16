import React from 'react';
import { AlertCircle, ArrowUpRight, BellRing, CalendarClock, CheckCircle2, Info, LoaderCircle } from 'lucide-react';
import { getActiveServiceAlerts } from '../utils/serviceAlerts';

const SEVERITY_LABELS = {
  info: 'Información',
  warning: 'Afección',
  critical: 'Servicio interrumpido'
};

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatRelativeTime(value) {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} días`;
}

export default function AlertsView({ alerts = [], updatedAt = null, receivedAt = null, loading = false, error = '' }) {
  const activeAlerts = getActiveServiceAlerts(alerts);
  const formattedUpdatedAt = formatDate(updatedAt);
  const consultedAt = receivedAt ? formatRelativeTime(receivedAt) : null;
  const statusLabel = error
    ? activeAlerts.length ? 'Mostrando el último dato disponible' : 'No se pudo verificar el servicio'
    : loading && !activeAlerts.length ? 'Consultando avisos del servicio' : 'Estado de avisos';

  return (
    <div className="alerts-page">
      <header className="page-intro">
        <p className="page-eyebrow">INFORMACIÓN DEL SERVICIO</p>
        <h1>Avisos e incidencias</h1>
        <p>Obras, desvíos y cambios que pueden afectar a tu viaje.</p>
      </header>

      <div className={`alerts-status-card ${error ? 'is-warning' : 'is-current'}`} role="status" aria-live="polite">
        <span className="alerts-status-icon">
          {error ? <AlertCircle size={19} aria-hidden="true" /> : <BellRing size={19} aria-hidden="true" />}
        </span>
        <span className="alerts-status-copy">
          <strong>{statusLabel}</strong>
          <span>
            {formattedUpdatedAt ? `Datos publicados ${formatRelativeTime(updatedAt)} · ${formattedUpdatedAt}` : 'Los avisos se consultan en el servicio oficial de TUSoria.'}
            {consultedAt && ` · consulta ${consultedAt}`}
          </span>
        </span>
        {loading && <LoaderCircle size={18} className="spinner" aria-hidden="true" />}
      </div>

      {error && (
        <div className="alerts-inline-message" role="alert">
          <Info size={17} aria-hidden="true" />
          <span>{error}{activeAlerts.length ? ' Los avisos guardados pueden haber cambiado.' : ' No interpretamos un error de conexión como ausencia de incidencias.'}</span>
        </div>
      )}

      {loading && !activeAlerts.length ? (
        <div className="alerts-empty-state" role="status">
          <LoaderCircle size={24} className="spinner" aria-hidden="true" />
          <h2>Consultando avisos</h2>
          <p>Estamos comprobando la información publicada para la red.</p>
        </div>
      ) : error && !activeAlerts.length ? (
        <div className="alerts-empty-state is-error">
          <AlertCircle size={25} aria-hidden="true" />
          <h2>Avisos temporalmente no disponibles</h2>
          <p>Vuelve a intentarlo cuando tengas conexión. No podemos confirmar ahora si hay incidencias.</p>
        </div>
      ) : activeAlerts.length === 0 ? (
        <div className="alerts-empty-state">
          <CheckCircle2 size={26} aria-hidden="true" />
          <h2>No hay avisos activos</h2>
          <p>No se han publicado incidencias vigentes para la red en este momento.</p>
        </div>
      ) : (
        <div className="alerts-list" aria-label={`${activeAlerts.length} avisos activos`}>
          {activeAlerts.map(alert => {
            const severity = ['info', 'warning', 'critical'].includes(alert.severity) ? alert.severity : 'info';
            const start = formatDate(alert.startsAt);
            const end = formatDate(alert.endsAt);
            return (
              <article key={alert.id} className={`service-alert severity-${severity}`}>
                <div className="service-alert-header">
                  <span className="severity-label">{SEVERITY_LABELS[severity]}</span>
                  {end && (
                    <span className="alert-expiry"><CalendarClock size={14} aria-hidden="true" /> Hasta {end}</span>
                  )}
                </div>
                <h2>{alert.title}</h2>
                <p className="service-alert-description">{alert.description}</p>
                <div className="service-alert-footer">
                  <div className="alert-line-list" aria-label="Líneas afectadas">
                    {(alert.lines || []).map(line => (
                      <span key={`${alert.id}-${line}`} className={`line-badge line-badge-${line.toLowerCase()}`}>{line}</span>
                    ))}
                  </div>
                  <div className="alert-meta">
                    {start && <span>Desde {start}</span>}
                    {alert.sourceUrl && (
                      <a href={alert.sourceUrl} target="_blank" rel="noopener noreferrer">
                        Fuente del aviso <ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
