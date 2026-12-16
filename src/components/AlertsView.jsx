import React from 'react';
import { getActiveServiceAlerts } from '../utils/serviceAlerts';

export default function AlertsView({
  alerts = [],
  updatedAt = null,
  loading = false,
  error = ''
}) {
  const active = getActiveServiceAlerts(alerts);
  const updated = updatedAt && Number.isFinite(Date.parse(updatedAt))
    ? new Date(updatedAt).toLocaleString('es-ES')
    : null;

  return (
    <div className="space-y">
      <div className="card" style={{ borderLeft: '4px solid #f59e0b' }}>
        <h2 style={{ margin: '0 0 0.25rem 0' }}>Incidencias y Obras</h2>
        <p className="text-sm text-accent" style={{ margin: 0 }}>
          Alertas activas en la red de TUSoria
        </p>
        {updated && <p className="text-xs text-secondary">Actualizado: {updated}</p>}
      </div>

      {error && (
        <div className="card" role="alert" style={{ borderLeft: '4px solid #f59e0b' }}>
          {error}
          {active.length > 0 && ' Se muestran los últimos avisos disponibles.'}
        </div>
      )}

      {loading && active.length === 0 && (
        <div className="card" role="status">Consultando avisos del servicio...</div>
      )}

      {!loading && active.length === 0 && !error && (
        <div className="card">No hay avisos activos en este momento.</div>
      )}

      {!loading && active.length === 0 && error && (
        <div className="card" role="status">
          No se puede confirmar si existen incidencias. Inténtalo de nuevo cuando haya conexión.
        </div>
      )}

      {active.map(alert => (
        <article key={alert.id} className="card" style={{
          borderLeft: `4px solid ${alert.severity === 'critical' ? '#dc2626' : '#f59e0b'}`
        }}>
          <div className="flex items-center gap-2" style={{
            justifyContent: 'space-between', marginBottom: '0.5rem'
          }}>
            <h3 style={{ margin: 0 }}>{alert.title}</h3>
            <span className="chip text-xs">
              {alert.severity === 'critical' ? 'Servicio interrumpido' :
                alert.severity === 'warning' ? 'Afección' : 'Información'}
            </span>
          </div>
          <p className="text-sm" style={{ margin: '0 0 0.75rem 0', whiteSpace: 'pre-line' }}>
            {alert.description}
          </p>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            {(alert.lines || []).map(line => (
              <span key={`${alert.id}-${line}`} className="line-badge">{line}</span>
            ))}
          </div>
          {alert.endsAt && (
            <p className="text-xs text-secondary">
              Hasta: {new Date(alert.endsAt).toLocaleString('es-ES')}
            </p>
          )}
          {alert.sourceUrl && (
            <a href={alert.sourceUrl} target="_blank" rel="noopener noreferrer">
              Fuente del aviso
            </a>
          )}
        </article>
      ))}
    </div>
  );
}
