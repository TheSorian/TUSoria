import { getAdminConfig, isAllowedAdminOrigin, sendJson, verifyAdminSession } from '../../lib/adminAuth.js';
import { readAlertsDocument, writeAlertsDocument } from '../../lib/alertsRepository.js';
import { validateAlertDocument } from '../../lib/alertValidation.js';

function parseBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 100_000) {
      const error = new Error('La lista de avisos supera el tamaño permitido.');
      error.statusCode = 413;
      throw error;
    }
    return req.body;
  }
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  if (Buffer.byteLength(raw, 'utf8') > 100_000) {
    const error = new Error('La lista de avisos supera el tamaño permitido.');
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
  const config = getAdminConfig();
  const session = verifyAdminSession(req, config);
  if (!session) return sendJson(res, 401, { error: 'Inicia sesión con una cuenta de administración.' });
  if (config.storageMissing.length > 0) {
    return sendJson(res, 503, { error: 'La conexión de escritura con GitHub no está configurada en el hosting.' });
  }

  if (req.method === 'GET') {
    try {
      const current = await readAlertsDocument(config);
      return sendJson(res, 200, { document: current.document, sha: current.sha, branch: config.branch });
    } catch (error) {
      return sendJson(res, error.statusCode || 502, { error: error.message || 'No se pudieron leer los avisos de GitHub.' });
    }
  }

  if (req.method === 'PUT') {
    if (!isAllowedAdminOrigin(req, config)) {
      return sendJson(res, 403, { error: 'Origen no permitido.' });
    }

    try {
      const body = parseBody(req);
      if (typeof body.expectedSha !== 'string') {
        return sendJson(res, 400, { error: 'Falta la revisión del archivo. Recarga los avisos antes de guardar.' });
      }
      const validated = validateAlertDocument({ alerts: body.alerts });
      if (!validated.ok) return sendJson(res, 400, { error: validated.error });

      const result = await writeAlertsDocument(config, validated.data, body.expectedSha, session.login);
      return sendJson(res, 200, {
        ok: true,
        sha: result.sha,
        commitSha: result.commitSha,
        branch: config.branch,
        message: 'Cambios guardados en GitHub. Los avisos publicados se actualizarán en la web en aproximadamente un minuto.'
      });
    } catch (error) {
      const status = error.statusCode || 502;
      return sendJson(res, status, { error: error.message || 'No se pudieron guardar los avisos.' });
    }
  }

  res.setHeader('Allow', 'GET, PUT');
  return sendJson(res, 405, { error: 'Método no permitido.' });
}
