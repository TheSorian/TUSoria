import React, { useCallback, useEffect, useState } from 'react';
import './AdminAlertsView.css';

const LINE_CODES = ['L1', 'L2', 'L3', 'L4', 'L4E', 'C', 'EX', 'LC'];
const EMPTY_DOCUMENT = { version: 1, updatedAt: null, alerts: [] };

function toLocalDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function fromLocalDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Comprueba las fechas del aviso.');
  return date.toISOString();
}

function makeSlug(value, existingIds = []) {
  const base = String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || `aviso-${Date.now()}`;
  const used = new Set(existingIds);
  if (!used.has(base)) return base;

  let suffix = 2;
  let candidate = base;
  while (used.has(candidate)) {
    const suffixText = `-${suffix}`;
    candidate = `${base.slice(0, 64 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
  return candidate;
}

function formatDate(value) {
  if (!value) return 'Sin fecha de caducidad';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Fecha no definida';
}

async function readJsonResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Error de servidor (${response.status}).`);
  return data;
}

export default function AdminAlertsView() {
  const [session, setSession] = useState(null);
  const [document, setDocument] = useState(EMPTY_DOCUMENT);
  const [fileSha, setFileSha] = useState('');
  const [isChecking, setIsChecking] = useState(true);
  const [isLoadingAlerts, setIsLoadingAlerts] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [success, setSuccess] = useState('');
  const [draft, setDraft] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  const loadAlerts = useCallback(async () => {
    setIsLoadingAlerts(true);
    setError('');
    try {
      const response = await fetch('/api/admin/alerts', { cache: 'no-store', credentials: 'same-origin' });
      const result = await readJsonResponse(response);
      setDocument(result.document || EMPTY_DOCUMENT);
      setFileSha(result.sha || '');
      setIsDirty(false);
    } catch (loadError) {
      setError(loadError.message || 'No se pudieron cargar los avisos.');
    } finally {
      setIsLoadingAlerts(false);
    }
  }, []);

  const submitLogin = async (event) => {
    event.preventDefault();
    setIsSigningIn(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword })
      });
      await readJsonResponse(response);
      setLoginPassword('');
      window.location.assign('/admin');
    } catch (loginError) {
      setAuthError(loginError.message || 'No se pudo iniciar sesión.');
    } finally {
      setIsSigningIn(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      try {
        const response = await fetch('/api/admin/session', { cache: 'no-store', credentials: 'same-origin' });
        const data = await readJsonResponse(response);
        if (cancelled) return;
        setSession(data);
        if (data.authenticated && data.storageConfigured) await loadAlerts();
      } catch (sessionError) {
        if (!cancelled) setError(sessionError.message || 'No se pudo consultar la sesión de administración.');
      } finally {
        if (!cancelled) setIsChecking(false);
      }
    }
    checkSession();
    return () => { cancelled = true; };
  }, [loadAlerts]);

  const startNewAlert = () => {
    setSuccess('');
    setError('');
    setDraft({
      id: '',
      title: '',
      description: '',
      severity: 'warning',
      lines: [],
      status: 'draft',
      startsAt: '',
      endsAt: '',
      sourceUrl: 'https://soria.avanzagrupo.com/avisos'
    });
  };

  const startEdit = (alert) => {
    setSuccess('');
    setError('');
    setDraft({
      ...alert,
      startsAt: toLocalDateTime(alert.startsAt),
      endsAt: toLocalDateTime(alert.endsAt),
      lines: [...(alert.lines || [])]
    });
  };

  const updateDraft = (key, value) => {
    setDraft(current => ({ ...current, [key]: value }));
  };

  const toggleLine = (line) => {
    setDraft(current => ({
      ...current,
      lines: current.lines.includes(line)
        ? current.lines.filter(item => item !== line)
        : [...current.lines, line]
    }));
  };

  const submitDraft = (event) => {
    event.preventDefault();
    if (!draft) return;

    const id = draft.id || makeSlug(draft.title, document.alerts.map(alert => alert.id));
    const normalized = {
      id,
      title: draft.title.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      lines: [...new Set(draft.lines)],
      status: draft.status,
      startsAt: fromLocalDateTime(draft.startsAt),
      endsAt: fromLocalDateTime(draft.endsAt),
      source: 'manual',
      sourceUrl: draft.sourceUrl.trim() || null,
      updatedAt: new Date().toISOString()
    };

    const exists = document.alerts.some(alert => alert.id === id);
    const nextAlerts = exists
      ? document.alerts.map(alert => alert.id === id ? normalized : alert)
      : [...document.alerts, normalized];
    setDocument(current => ({ ...current, alerts: nextAlerts }));
    setDraft(null);
    setIsDirty(true);
    setSuccess('Aviso preparado. No será público hasta guardar los cambios en GitHub.');
    setError('');
  };

  const deleteAlert = (alert) => {
    if (!window.confirm(`¿Eliminar «${alert.title}»? Recuerda guardar los cambios.`)) return;
    setDocument(current => ({ ...current, alerts: current.alerts.filter(item => item.id !== alert.id) }));
    setDraft(null);
    setIsDirty(true);
    setSuccess('Aviso eliminado de la edición. Guarda los cambios para que la retirada se refleje en la web.');
    setError('');
  };

  const saveAll = async () => {
    setIsSaving(true);
    setError('');
    setSuccess('');
    try {
      const response = await fetch('/api/admin/alerts', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alerts: document.alerts, expectedSha: fileSha })
      });
      const result = await readJsonResponse(response);
      setFileSha(result.sha || fileSha);
      setDocument(current => ({ ...current, updatedAt: new Date().toISOString() }));
      setIsDirty(false);
      setSuccess(result.message || 'Cambios guardados.');
    } catch (saveError) {
      setError(saveError.message || 'No se pudieron guardar los avisos.');
    } finally {
      setIsSaving(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/admin/session', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Navigate even if the network is unavailable; the session will expire automatically.
    } finally {
      window.location.assign('/admin');
    }
  };

  if (isChecking) {
    return <main className="admin-page"><div className="admin-card admin-loading">Comprobando acceso…</div></main>;
  }

  if (!session?.authenticated) {
    return (
      <main className="admin-page">
        <section className="admin-card admin-login-card">
          <a className="admin-back-link" href="/">← Volver a TUSoria</a>
          <div className="admin-eyebrow">Panel privado</div>
          <h1>Gestión de avisos</h1>
          <p className="admin-muted">Introduce la contraseña de administración para editar los avisos del servicio.</p>
          {authError && <div className="admin-message admin-message-error" role="alert">{authError}</div>}
          {error && <div className="admin-message admin-message-error" role="alert">{error}</div>}
          {!session?.authConfigured ? (
            <div className="admin-setup-box">
              <strong>Falta configurar el acceso en el hosting.</strong>
              <p>El panel está cerrado por defecto. Configura <code>ADMIN_PASSWORD</code>, <code>ADMIN_APP_ORIGIN</code> y <code>ADMIN_SESSION_SECRET</code> siguiendo <code>docs/ALERTS_ADMIN.md</code>.</p>
              {session?.missingAuth?.length > 0 && <code className="admin-env-list">{session.missingAuth.join('\n')}</code>}
            </div>
          ) : (
            <form className="admin-login-form" onSubmit={submitLogin}>
              <label className="admin-field" htmlFor="admin-password">
                <span>Contraseña</span>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={event => setLoginPassword(event.target.value)}
                  required
                />
              </label>
              <button className="admin-button admin-button-primary" type="submit" disabled={isSigningIn || !loginPassword}>
                {isSigningIn ? 'Comprobando…' : 'Entrar'}
              </button>
            </form>
          )}
        </section>
      </main>
    );
  }

  if (!session.storageConfigured) {
    return (
      <main className="admin-page">
        <section className="admin-card admin-login-card">
          <a className="admin-back-link" href="/">← Volver a TUSoria</a>
          <div className="admin-eyebrow">Sesión de administración activa</div>
          <h1>Conecta GitHub para guardar</h1>
          <p className="admin-muted">La sesión está protegida, pero falta configurar el acceso de escritura al repositorio.</p>
          <div className="admin-setup-box">
            <strong>Variables de hosting pendientes</strong>
            <code className="admin-env-list">{(session.missingStorage || []).join('\n')}</code>
            <p>Consulta <code>docs/ALERTS_ADMIN.md</code>. No pongas credenciales en el navegador ni en el repositorio.</p>
          </div>
          <button className="admin-button admin-button-secondary" onClick={logout}>Cerrar sesión</button>
        </section>
      </main>
    );
  }

  return (
    <main className="admin-page">
      <section className="admin-card admin-workspace">
        <header className="admin-header">
          <div>
            <a className="admin-back-link" href="/">← Volver a TUSoria</a>
            <div className="admin-eyebrow">Panel privado · sesión de administrador</div>
            <h1>Gestión de avisos</h1>
            <p className="admin-muted">El contenido se guarda en GitHub. Solo los avisos publicados y vigentes se muestran en la web.</p>
          </div>
          <button className="admin-button admin-button-secondary" onClick={logout}>Cerrar sesión</button>
        </header>

        {(error || authError) && <div className="admin-message admin-message-error" role="alert">{error || authError}</div>}
        {success && <div className="admin-message admin-message-success" role="status">{success}</div>}

        <div className="admin-toolbar">
          <div>
            <strong>{document.alerts.length}</strong> avisos · rama <code>{session.branch || 'main'}</code>
            {isDirty && <span className="admin-unsaved">Cambios sin guardar</span>}
          </div>
          <div className="admin-toolbar-actions">
            <button
              className="admin-button admin-button-secondary"
              onClick={() => {
                if ((isDirty || draft) && !window.confirm('Descartar los cambios sin guardar y volver a cargar los avisos de GitHub?')) return;
                setDraft(null);
                loadAlerts();
              }}
              disabled={isLoadingAlerts || isSaving}
            >Recargar</button>
            <button className="admin-button admin-button-primary" onClick={startNewAlert} disabled={Boolean(draft)}>＋ Nuevo aviso</button>
          </div>
        </div>

        {draft && (
          <form className="admin-editor" onSubmit={submitDraft}>
            <div className="admin-editor-heading">
              <div>
                <div className="admin-eyebrow">{draft.id ? 'Editar aviso' : 'Nuevo aviso'}</div>
                <h2>{draft.id ? draft.title : 'Completa los datos'}</h2>
              </div>
              <button type="button" className="admin-icon-button" onClick={() => setDraft(null)} aria-label="Cerrar edición">×</button>
            </div>

            <label className="admin-field">
              <span>Título</span>
              <input value={draft.title} onChange={event => updateDraft('title', event.target.value)} maxLength={140} required />
            </label>
            <label className="admin-field">
              <span>Descripción</span>
              <textarea value={draft.description} onChange={event => updateDraft('description', event.target.value)} maxLength={3000} rows={4} required />
            </label>

            <div className="admin-field-grid">
              <label className="admin-field">
                <span>Importancia</span>
                <select value={draft.severity} onChange={event => updateDraft('severity', event.target.value)}>
                  <option value="info">Información</option>
                  <option value="warning">Aviso</option>
                  <option value="critical">Incidencia importante</option>
                </select>
              </label>
              <label className="admin-field">
                <span>Visibilidad</span>
                <select value={draft.status} onChange={event => updateDraft('status', event.target.value)}>
                  <option value="draft">Borrador (no visible al público)</option>
                  <option value="published">Publicado</option>
                </select>
              </label>
            </div>

            <fieldset className="admin-lines-field">
              <legend>Líneas afectadas</legend>
              <div className="admin-lines-grid">
                {LINE_CODES.map(line => (
                  <label key={line} className="admin-line-option">
                    <input type="checkbox" checked={draft.lines.includes(line)} onChange={() => toggleLine(line)} />
                    <span>{line}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="admin-field-grid">
              <label className="admin-field">
                <span>Válido desde (opcional)</span>
                <input type="datetime-local" value={draft.startsAt} onChange={event => updateDraft('startsAt', event.target.value)} />
              </label>
              <label className="admin-field">
                <span>Caduca el (opcional)</span>
                <input type="datetime-local" value={draft.endsAt} onChange={event => updateDraft('endsAt', event.target.value)} />
              </label>
            </div>
            <p className="admin-field-hint">Sin fecha de caducidad, el aviso seguirá visible hasta que lo retires o lo edites.</p>

            <label className="admin-field">
              <span>Enlace de origen (HTTPS, opcional)</span>
              <input type="url" value={draft.sourceUrl || ''} onChange={event => updateDraft('sourceUrl', event.target.value)} placeholder="https://…" />
            </label>

            <div className="admin-editor-actions">
              <button type="button" className="admin-button admin-button-secondary" onClick={() => setDraft(null)}>Cancelar</button>
              <button type="submit" className="admin-button admin-button-primary">Aplicar a la lista</button>
            </div>
          </form>
        )}

        {isLoadingAlerts ? (
          <div className="admin-empty">Cargando avisos del repositorio…</div>
        ) : document.alerts.length === 0 ? (
          <div className="admin-empty">Todavía no hay avisos. Puedes crear uno con «Nuevo aviso».</div>
        ) : (
          <div className="admin-alert-list">
            {document.alerts.map(alert => (
              <article className="admin-alert-item" key={alert.id}>
                <div className="admin-alert-copy">
                  <div className="admin-alert-meta">
                    <span className={`admin-status-pill ${alert.status === 'published' ? 'is-published' : 'is-draft'}`}>
                      {alert.status === 'published' ? 'Publicado' : 'Borrador'}
                    </span>
                    <span className={`admin-severity severity-${alert.severity}`}>{alert.severity}</span>
                    <span>{alert.lines?.length ? alert.lines.join(' · ') : 'Sin líneas seleccionadas'}</span>
                  </div>
                  <h2>{alert.title}</h2>
                  <p>{alert.description}</p>
                  <small>
                    {alert.startsAt ? `Desde ${formatDate(alert.startsAt)} · ` : 'Desde ahora · '}
                    {alert.endsAt ? `caduca ${formatDate(alert.endsAt)}` : 'sin fecha de caducidad'}
                  </small>
                </div>
                <div className="admin-alert-actions">
                  <button className="admin-button admin-button-secondary" onClick={() => startEdit(alert)} disabled={Boolean(draft)}>Editar</button>
                  <button className="admin-button admin-button-danger" onClick={() => deleteAlert(alert)} disabled={Boolean(draft)}>Eliminar</button>
                </div>
              </article>
            ))}
          </div>
        )}

        <footer className="admin-savebar">
          <p>{document.updatedAt ? `Última edición: ${formatDate(document.updatedAt)}` : 'Los borradores no se muestran en la app pública.'}</p>
          <button className="admin-button admin-button-primary" onClick={saveAll} disabled={!isDirty || isSaving || Boolean(draft) || isLoadingAlerts}>
            {isSaving ? 'Guardando en GitHub…' : 'Guardar cambios en GitHub'}
          </button>
        </footer>
      </section>
    </main>
  );
}
