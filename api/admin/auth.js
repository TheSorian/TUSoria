import {
  clearAdminLoginFailures,
  getAdminConfig,
  getAdminLoginRateLimit,
  isAllowedAdminOrigin,
  recordAdminLoginFailure,
  sendJson,
  setAdminSessionCookie,
  verifyAdminPassword
} from '../../lib/adminAuth.js';

const MAX_LOGIN_BODY_BYTES = 10_000;

function parseLoginBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > MAX_LOGIN_BODY_BYTES) {
      const error = new Error('La petición supera el tamaño permitido.');
      error.statusCode = 413;
      throw error;
    }
    return req.body;
  }

  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  if (Buffer.byteLength(raw, 'utf8') > MAX_LOGIN_BODY_BYTES) {
    const error = new Error('La petición supera el tamaño permitido.');
    error.statusCode = 413;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error('El cuerpo de la petición no contiene JSON válido.');
    error.statusCode = 400;
    throw error;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  const config = getAdminConfig();
  if (!isAllowedAdminOrigin(req, config)) {
    return sendJson(res, 403, { error: 'Origen no permitido.' });
  }
  if (config.authMissing.length > 0) {
    return sendJson(res, 503, { error: 'El acceso de administración todavía no está configurado en el hosting.' });
  }
  if (!String(req.headers?.['content-type'] || '').toLowerCase().includes('application/json')) {
    return sendJson(res, 415, { error: 'El inicio de sesión requiere una petición JSON.' });
  }

  const rateLimit = getAdminLoginRateLimit(req);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.retryAfter));
    return sendJson(res, 429, { error: 'Demasiados intentos. Espera antes de volver a intentarlo.' });
  }

  let body;
  try {
    body = parseLoginBody(req);
  } catch (error) {
    return sendJson(res, error.statusCode || 400, { error: error.message || 'Petición no válida.' });
  }

  if (!verifyAdminPassword(body.password, config)) {
    const afterFailure = recordAdminLoginFailure(req);
    if (!afterFailure.allowed) {
      res.setHeader('Retry-After', String(afterFailure.retryAfter));
      return sendJson(res, 429, { error: 'Demasiados intentos. Espera antes de volver a intentarlo.' });
    }
    return sendJson(res, 401, { error: 'La contraseña no es correcta.' });
  }

  clearAdminLoginFailures(req);
  setAdminSessionCookie(res, 'admin', config);
  return sendJson(res, 200, { ok: true });
}
