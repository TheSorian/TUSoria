import {
  clearAdminCookies,
  getAdminConfig,
  isAllowedAdminOrigin,
  sendJson,
  verifyAdminSession
} from '../../lib/adminAuth.js';

export default async function handler(req, res) {
  const config = getAdminConfig();
  const session = verifyAdminSession(req, config);

  if (req.method === 'GET') {
    return sendJson(res, 200, {
      authenticated: Boolean(session),
      login: session?.login || null,
      authConfigured: config.authMissing.length === 0,
      storageConfigured: config.storageMissing.length === 0,
      branch: config.branch,
      missingAuth: config.authMissing,
      missingStorage: config.storageMissing
    });
  }

  if (req.method === 'POST') {
    if (!isAllowedAdminOrigin(req, config)) {
      return sendJson(res, 403, { error: 'Origen no permitido.' });
    }
    if (!session) return sendJson(res, 401, { error: 'Inicia sesión para continuar.' });
    clearAdminCookies(res);
    return sendJson(res, 200, { ok: true });
  }

  res.setHeader('Allow', 'GET, POST');
  return sendJson(res, 405, { error: 'Método no permitido.' });
}
