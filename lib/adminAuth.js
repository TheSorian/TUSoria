import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const ADMIN_SESSION_COOKIE = 'tusoria_admin_session';
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
export const ADMIN_PASSWORD_MIN_LENGTH = 20;

const ADMIN_COOKIE_PATH = '/api/admin';
const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const MAX_TRACKED_LOGIN_ADDRESSES = 5_000;
const loginFailures = new Map();

function getPasswordLength(value) {
  return [...String(value || '')].length;
}

export function getAdminConfig(env = process.env) {
  const repository = String(env.ALERTS_GITHUB_REPOSITORY || '').trim();
  const repositoryParts = repository.split('/');
  const [owner = '', repo = ''] = repositoryParts;
  let appOrigin = '';

  try {
    const parsedOrigin = new URL(env.ADMIN_APP_ORIGIN || '');
    if (
      parsedOrigin.protocol === 'https:' &&
      parsedOrigin.pathname === '/' &&
      !parsedOrigin.search &&
      !parsedOrigin.hash &&
      !parsedOrigin.username &&
      !parsedOrigin.password
    ) appOrigin = parsedOrigin.origin;
  } catch {
    appOrigin = '';
  }

  const adminPassword = String(env.ADMIN_PASSWORD || '');
  const sessionSecret = String(env.ADMIN_SESSION_SECRET || '');
  const authMissing = [];
  if (getPasswordLength(adminPassword) < ADMIN_PASSWORD_MIN_LENGTH) {
    authMissing.push(`ADMIN_PASSWORD (mínimo ${ADMIN_PASSWORD_MIN_LENGTH} caracteres)`);
  }
  if (!appOrigin) authMissing.push('ADMIN_APP_ORIGIN (origen HTTPS del panel)');
  if (sessionSecret.length < 32) authMissing.push('ADMIN_SESSION_SECRET (mínimo 32 caracteres)');

  const storageMissing = [];
  const branch = String(env.ALERTS_GITHUB_BRANCH || 'main').trim();
  if (!env.ALERTS_GITHUB_TOKEN) storageMissing.push('ALERTS_GITHUB_TOKEN');
  if (repositoryParts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    storageMissing.push('ALERTS_GITHUB_REPOSITORY (repositorio privado en formato propietario/repositorio)');
  }
  if (!branch) storageMissing.push('ALERTS_GITHUB_BRANCH');

  return {
    appOrigin,
    adminPassword,
    sessionSecret,
    repository,
    owner,
    repo,
    token: env.ALERTS_GITHUB_TOKEN || '',
    branch,
    authMissing,
    storageMissing
  };
}

export function readCookie(req, name) {
  const raw = req?.headers?.cookie || '';
  const entry = String(raw).split(';').map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  if (!entry) return '';
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return '';
  }
}

function signature(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function constantTimeEquals(left, right) {
  const leftDigest = createHash('sha256').update(String(left || '')).digest();
  const rightDigest = createHash('sha256').update(String(right || '')).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

function passwordVersion(password) {
  return createHash('sha256').update(String(password || '')).digest('base64url');
}

export function verifyAdminPassword(suppliedPassword, config) {
  if (typeof suppliedPassword !== 'string' || suppliedPassword.length > 4096 || !config.adminPassword) return false;
  return constantTimeEquals(suppliedPassword, config.adminPassword);
}

export function createAdminSession(login, config, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({
    login: String(login).toLowerCase(),
    authVersion: passwordVersion(config.adminPassword),
    exp: Math.floor(now / 1000) + ADMIN_SESSION_TTL_SECONDS,
    nonce: randomBytes(12).toString('base64url')
  })).toString('base64url');
  return `${payload}.${signature(payload, config.sessionSecret)}`;
}

export function verifyAdminSession(req, config, now = Date.now()) {
  if (config.authMissing.length > 0) return null;
  const token = readCookie(req, ADMIN_SESSION_COOKIE);
  const [payload, suppliedSignature, extra] = token.split('.');
  if (!payload || !suppliedSignature || extra !== undefined) return null;
  if (!constantTimeEquals(signature(payload, config.sessionSecret), suppliedSignature)) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const login = String(session.login || '').toLowerCase();
    if (login !== 'admin') return null;
    if (!constantTimeEquals(session.authVersion, passwordVersion(config.adminPassword))) return null;
    if (!Number.isFinite(session.exp) || session.exp <= Math.floor(now / 1000)) return null;
    return { login, expiresAt: session.exp };
  } catch {
    return null;
  }
}

function getLoginAddress(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const addresses = Array.isArray(forwarded) ? forwarded : String(forwarded || '').split(',');
  return String(addresses.at(-1) || req?.socket?.remoteAddress || 'unknown').trim() || 'unknown';
}

function pruneExpiredLoginFailures(now) {
  for (const [address, entry] of loginFailures) {
    if (entry.resetAt <= now) loginFailures.delete(address);
  }
  if (loginFailures.size > MAX_TRACKED_LOGIN_ADDRESSES) {
    const excess = loginFailures.size - MAX_TRACKED_LOGIN_ADDRESSES;
    let removed = 0;
    for (const address of loginFailures.keys()) {
      loginFailures.delete(address);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function getAdminLoginRateLimit(req, now = Date.now()) {
  const address = getLoginAddress(req);
  const entry = loginFailures.get(address);
  if (!entry || entry.resetAt <= now) {
    if (entry) loginFailures.delete(address);
    return { allowed: true, retryAfter: 0 };
  }
  const allowed = entry.failures < LOGIN_MAX_FAILURES;
  return {
    allowed,
    retryAfter: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
  };
}

export function recordAdminLoginFailure(req, now = Date.now()) {
  const address = getLoginAddress(req);
  let entry = loginFailures.get(address);
  if (!entry || entry.resetAt <= now) {
    entry = { failures: 0, resetAt: now + LOGIN_FAILURE_WINDOW_MS };
  }
  entry.failures += 1;
  loginFailures.set(address, entry);
  if (loginFailures.size > MAX_TRACKED_LOGIN_ADDRESSES) pruneExpiredLoginFailures(now);
  return getAdminLoginRateLimit(req, now);
}

export function clearAdminLoginFailures(req) {
  loginFailures.delete(getLoginAddress(req));
}

function cookieString(name, value, { path, maxAge, clear = false } = {}) {
  const parts = [
    `${name}=${clear ? '' : encodeURIComponent(value)}`,
    `Path=${path}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax'
  ];
  if (clear) parts.push('Max-Age=0');
  else if (Number.isFinite(maxAge)) parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

function appendCookie(res, value) {
  const current = res.getHeader?.('Set-Cookie');
  const values = current ? (Array.isArray(current) ? current : [current]) : [];
  res.setHeader('Set-Cookie', [...values, value]);
}

export function setAdminSessionCookie(res, login, config) {
  const token = createAdminSession(login, config);
  appendCookie(res, cookieString(ADMIN_SESSION_COOKIE, token, {
    path: ADMIN_COOKIE_PATH,
    maxAge: ADMIN_SESSION_TTL_SECONDS
  }));
}

export function clearAdminCookies(res) {
  res.setHeader('Set-Cookie', cookieString(ADMIN_SESSION_COOKIE, '', { path: ADMIN_COOKIE_PATH, clear: true }));
}

export function isAllowedAdminOrigin(req, config) {
  const origin = req?.headers?.origin;
  return Boolean(origin && config.appOrigin && origin === config.appOrigin);
}

export function appendSecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
}

export function sendJson(res, statusCode, body) {
  appendSecurityHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}
