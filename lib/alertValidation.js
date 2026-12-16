const ALLOWED_LINES = new Set(['L1', 'L2', 'L3', 'L4', 'L4E', 'C', 'EX', 'LC']);
const ALLOWED_SEVERITIES = new Set(['info', 'warning', 'critical']);
const ALLOWED_STATUSES = new Set(['draft', 'published']);
const MAX_ALERTS = 100;
const MAX_TITLE_LENGTH = 140;
const MAX_DESCRIPTION_LENGTH = 3000;

const ISO_UTC_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function isOptionalIsoDate(value) {
  return value === null || value === '' || (
    typeof value === 'string' && ISO_UTC_DATE_RE.test(value) && Number.isFinite(Date.parse(value))
  );
}

function cleanOptionalUrl(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

export function validateAlertDocument(input, updatedAt = new Date().toISOString()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'El documento de avisos no es válido.' };
  }

  if (!Array.isArray(input.alerts) || input.alerts.length > MAX_ALERTS) {
    return { ok: false, error: `La lista debe contener entre 0 y ${MAX_ALERTS} avisos.` };
  }

  const ids = new Set();
  const alerts = [];

  for (let index = 0; index < input.alerts.length; index += 1) {
    const alert = input.alerts[index];
    const label = `Aviso ${index + 1}`;
    if (!alert || typeof alert !== 'object' || Array.isArray(alert)) {
      return { ok: false, error: `${label}: el formato no es válido.` };
    }

    const id = typeof alert.id === 'string' ? alert.id.trim() : '';
    const title = typeof alert.title === 'string' ? alert.title.trim() : '';
    const description = typeof alert.description === 'string' ? alert.description.trim() : '';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(id) || id.length > 64) {
      return { ok: false, error: `${label}: identificador no válido.` };
    }
    if (ids.has(id)) return { ok: false, error: `El identificador «${id}» está repetido.` };
    ids.add(id);

    if (!title || title.length > MAX_TITLE_LENGTH) {
      return { ok: false, error: `${label}: el título debe tener entre 1 y ${MAX_TITLE_LENGTH} caracteres.` };
    }
    if (!description || description.length > MAX_DESCRIPTION_LENGTH) {
      return { ok: false, error: `${label}: la descripción debe tener entre 1 y ${MAX_DESCRIPTION_LENGTH} caracteres.` };
    }
    if (!ALLOWED_SEVERITIES.has(alert.severity)) {
      return { ok: false, error: `${label}: severidad no válida.` };
    }
    if (!ALLOWED_STATUSES.has(alert.status)) {
      return { ok: false, error: `${label}: estado no válido.` };
    }
    if (!Array.isArray(alert.lines) || alert.lines.length > ALLOWED_LINES.size || alert.lines.some(line => !ALLOWED_LINES.has(line))) {
      return { ok: false, error: `${label}: comprueba las líneas afectadas.` };
    }
    if (!isOptionalIsoDate(alert.startsAt) || !isOptionalIsoDate(alert.endsAt)) {
      return { ok: false, error: `${label}: fecha de inicio o caducidad no válida.` };
    }

    const startsAt = alert.startsAt || null;
    const endsAt = alert.endsAt || null;
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      return { ok: false, error: `${label}: la caducidad debe ser posterior al inicio.` };
    }

    const sourceUrl = cleanOptionalUrl(alert.sourceUrl);
    if (sourceUrl === undefined) {
      return { ok: false, error: `${label}: el enlace de origen debe ser una URL HTTPS válida.` };
    }

    alerts.push({
      id,
      title,
      description,
      severity: alert.severity,
      lines: [...new Set(alert.lines)],
      status: alert.status,
      startsAt,
      endsAt,
      source: alert.source === 'avanza' ? 'avanza' : 'manual',
      sourceUrl,
      updatedAt
    });
  }

  return {
    ok: true,
    data: {
      version: 1,
      updatedAt,
      alerts
    }
  };
}
