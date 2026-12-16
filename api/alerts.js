import { getAdminConfig, sendJson } from '../lib/adminAuth.js';
import { DEFAULT_ALERTS_DOCUMENT, readAlertsDocument } from '../lib/alertsRepository.js';

function isActivePublishedAlert(alert, now) {
  if (!alert || alert.status !== 'published') return false;

  if (alert.startsAt) {
    const startsAt = Date.parse(alert.startsAt);
    if (!Number.isFinite(startsAt) || startsAt > now) return false;
  }
  if (alert.endsAt) {
    const endsAt = Date.parse(alert.endsAt);
    if (!Number.isFinite(endsAt) || endsAt <= now) return false;
  }
  return true;
}

function getPublicAlertsCacheControl(document, now) {
  let nextBoundary = now + 60_000;
  for (const alert of document.alerts) {
    for (const value of [alert.startsAt, alert.endsAt]) {
      if (!value) continue;
      const boundary = Date.parse(value);
      if (Number.isFinite(boundary) && boundary > now && boundary < nextBoundary) nextBoundary = boundary;
    }
  }
  const ttlSeconds = Math.max(0, Math.floor((nextBoundary - now) / 1000));
  return `public, max-age=0, s-maxage=${ttlSeconds}, stale-while-revalidate=0`;
}

function sendPublicAlerts(res, document, warning = '') {
  const now = Date.now();
  const alerts = document.alerts
    .filter(alert => isActivePublishedAlert(alert, now))
    .map(alert => ({
      id: alert.id,
      title: alert.title,
      description: alert.description,
      severity: alert.severity,
      lines: alert.lines,
      status: 'published',
      startsAt: alert.startsAt,
      endsAt: alert.endsAt,
      sourceUrl: alert.sourceUrl
    }));

  res.setHeader('Cache-Control', getPublicAlertsCacheControl(document, now));
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = 200;
  return res.end(JSON.stringify({
    alerts,
    updatedAt: document.updatedAt || null,
    ...(warning ? { warning } : {})
  }));
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  const config = getAdminConfig();
  if (config.storageMissing.length > 0) {
    return sendPublicAlerts(
      res,
      DEFAULT_ALERTS_DOCUMENT,
      'La administración aún no está configurada; no se han cargado avisos y no se puede confirmar si hay incidencias.'
    );
  }

  try {
    const { document } = await readAlertsDocument(config);
    return sendPublicAlerts(res, document);
  } catch {
    return sendJson(res, 502, { error: 'No se pudieron consultar los avisos del servicio.' });
  }
}
