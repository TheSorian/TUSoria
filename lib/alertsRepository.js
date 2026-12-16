import defaultAlertsDocument from '../src/data/serviceAlerts.json' with { type: 'json' };
import { validateAlertDocument } from './alertValidation.js';

const ALERTS_FILE_PATH = 'src/data/serviceAlerts.json';
const API_ROOT = 'https://api.github.com';
export const DEFAULT_ALERTS_DOCUMENT = JSON.parse(JSON.stringify(defaultAlertsDocument));

function apiHeaders(config) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'TUSoria-alerts-admin',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function repositoryUrl(config) {
  return `${API_ROOT}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
}

function contentsUrl(config) {
  const encodedPath = ALERTS_FILE_PATH.split('/').map(encodeURIComponent).join('/');
  return `${repositoryUrl(config)}/contents/${encodedPath}`;
}

async function requestGitHub(url, config, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { ...apiHeaders(config), ...(options.headers || {}) },
      signal: AbortSignal.timeout(12_000)
    });
  } catch {
    throw new Error('No se pudo conectar con GitHub. Inténtalo de nuevo.');
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // GitHub should return JSON; report a generic error below if it does not.
  }

  if (!response.ok) {
    if (response.status === 404) {
      const error = new Error('No se encontró el repositorio o el archivo de avisos en la rama configurada.');
      error.statusCode = 404;
      throw error;
    }
    if (response.status === 409 || response.status === 422) {
      const error = new Error('El archivo cambió o GitHub rechazó la actualización. Recarga los avisos e inténtalo otra vez.');
      error.statusCode = 409;
      throw error;
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('GitHub rechazó la credencial o no tiene permiso para editar el archivo de avisos.');
    }
    throw new Error(`GitHub no pudo completar la operación (HTTP ${response.status}).`);
  }

  return body;
}

async function assertPrivateRepository(config) {
  const metadata = await requestGitHub(repositoryUrl(config), config);
  if (metadata?.private !== true) {
    const error = new Error('El repositorio configurado para los avisos debe ser privado.');
    error.statusCode = 403;
    throw error;
  }
}

export async function readAlertsDocument(config) {
  await assertPrivateRepository(config);
  const url = new URL(contentsUrl(config));
  url.searchParams.set('ref', config.branch);

  let result;
  try {
    result = await requestGitHub(url.toString(), config);
  } catch (error) {
    // Keep a new private storage repository empty; do not republish old public notices.
    if (error.statusCode === 404) {
      return { document: JSON.parse(JSON.stringify(DEFAULT_ALERTS_DOCUMENT)), sha: '' };
    }
    throw error;
  }

  if (result?.type !== 'file' || typeof result.content !== 'string' || !result.sha) {
    throw new Error('La ruta de avisos no apunta a un archivo JSON válido.');
  }

  try {
    const text = Buffer.from(result.content.replace(/\s/g, ''), 'base64').toString('utf8');
    const document = JSON.parse(text);
    if (!document || document.version !== 1 || !Array.isArray(document.alerts)) {
      throw new Error('invalid alerts schema');
    }
    if (document.updatedAt !== null && (typeof document.updatedAt !== 'string' || !Number.isFinite(Date.parse(document.updatedAt)))) {
      throw new Error('invalid update timestamp');
    }
    const validation = validateAlertDocument({ alerts: document.alerts }, document.updatedAt ?? undefined);
    if (!validation.ok) throw new Error('invalid alert data');
    return { document, sha: result.sha };
  } catch {
    throw new Error('El JSON de avisos del repositorio no se puede leer.');
  }
}

export async function writeAlertsDocument(config, document, expectedSha, editedBy) {
  const current = await readAlertsDocument(config);
  if (expectedSha !== current.sha) {
    const error = new Error('Otra persona editó los avisos desde que abriste esta página. Recarga antes de guardar.');
    error.statusCode = 409;
    throw error;
  }

  const encodedPath = ALERTS_FILE_PATH.split('/').map(encodeURIComponent).join('/');
  const url = `${API_ROOT}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
  const content = `${JSON.stringify(document, null, 2)}\n`;
  const payload = {
    message: `chore(alerts): update service notices (${String(editedBy).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 39)})`,
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch: config.branch
  };
  if (current.sha) payload.sha = current.sha;

  const result = await requestGitHub(url, config, {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
  if (!result?.content?.sha) throw new Error('GitHub no devolvió la revisión del archivo guardado.');

  return {
    sha: result.content.sha,
    commitSha: result?.commit?.sha || null
  };
}
