import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  clearAdminLoginFailures,
  createAdminSession,
  getAdminConfig,
  getAdminLoginRateLimit,
  readCookie,
  recordAdminLoginFailure,
  setAdminSessionCookie,
  verifyAdminPassword,
  verifyAdminSession
} from '../lib/adminAuth.js';

const baseEnv = {
  ADMIN_PASSWORD: 'a-very-long-test-password-for-tusoria-admin',
  ADMIN_APP_ORIGIN: 'https://tusoria.example',
  ADMIN_SESSION_SECRET: 'a-secure-random-test-secret-with-at-least-32-chars',
  ALERTS_GITHUB_TOKEN: 'test-token',
  ALERTS_GITHUB_REPOSITORY: 'TheSorian/tusoria-alerts-private',
  ALERTS_GITHUB_BRANCH: 'main'
};

const rateLimitRequest = { headers: { 'x-forwarded-for': '203.0.113.200' } };

afterEach(() => clearAdminLoginFailures(rateLimitRequest));

describe('admin password configuration and sessions', () => {
  it('accepts complete HTTPS password configuration', () => {
    const config = getAdminConfig(baseEnv);
    expect(config.authMissing).toEqual([]);
    expect(config.storageMissing).toEqual([]);
    expect(config.appOrigin).toBe('https://tusoria.example');
    expect(config.repository).toBe('TheSorian/tusoria-alerts-private');
  });

  it('requires a long password, a valid HTTPS origin, and a sufficiently long session secret', () => {
    const config = getAdminConfig({
      ...baseEnv,
      ADMIN_PASSWORD: 'short',
      ADMIN_APP_ORIGIN: 'http://tusoria.example',
      ADMIN_SESSION_SECRET: 'too-short'
    });
    expect(config.authMissing).toContain(`ADMIN_PASSWORD (mínimo ${ADMIN_PASSWORD_MIN_LENGTH} caracteres)`);
    expect(config.authMissing).toContain('ADMIN_APP_ORIGIN (origen HTTPS del panel)');
    expect(config.authMissing).toContain('ADMIN_SESSION_SECRET (mínimo 32 caracteres)');
  });

  it('requires an explicit private storage repository', () => {
    const config = getAdminConfig({ ...baseEnv, ALERTS_GITHUB_REPOSITORY: '' });
    expect(config.storageMissing.some(item => item.includes('ALERTS_GITHUB_REPOSITORY'))).toBe(true);
  });

  it('compares passwords and signs, verifies, expires, and invalidates sessions after password rotation', () => {
    const config = getAdminConfig(baseEnv);
    const now = Date.parse('2026-12-14T12:00:00.000Z');
    const token = createAdminSession('admin', config, now);
    const req = { headers: { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}` } };

    expect(verifyAdminPassword(baseEnv.ADMIN_PASSWORD, config)).toBe(true);
    expect(verifyAdminPassword('wrong password', config)).toBe(false);
    expect(verifyAdminSession(req, config, now)).toMatchObject({ login: 'admin' });
    expect(verifyAdminSession(req, config, now + ADMIN_SESSION_TTL_SECONDS * 1000)).toBeNull();

    const visitorToken = createAdminSession('visitor', config, now);
    expect(verifyAdminSession({ headers: { cookie: `${ADMIN_SESSION_COOKIE}=${visitorToken}` } }, config, now)).toBeNull();

    const rotatedConfig = getAdminConfig({ ...baseEnv, ADMIN_PASSWORD: 'another-long-test-password-for-admin' });
    expect(verifyAdminSession(req, rotatedConfig, now)).toBeNull();

    const tamperedToken = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyAdminSession({ headers: { cookie: `${ADMIN_SESSION_COOKIE}=${tamperedToken}` } }, config, now)).toBeNull();
  });

  it('sets a Secure, HttpOnly, SameSite cookie scoped to admin API paths', () => {
    const config = getAdminConfig(baseEnv);
    let cookie;
    const response = {
      getHeader: () => undefined,
      setHeader: (_name, value) => { cookie = value; }
    };
    setAdminSessionCookie(response, 'admin', config);

    expect(Array.isArray(cookie)).toBe(true);
    expect(cookie[0]).toContain('Path=/api/admin');
    expect(cookie[0]).toContain('HttpOnly');
    expect(cookie[0]).toContain('Secure');
    expect(cookie[0]).toContain('SameSite=Lax');
    expect(readCookie({ headers: { cookie: cookie[0] } }, ADMIN_SESSION_COOKIE)).toBeTruthy();
  });

  it('temporarily blocks an address after repeated failed logins', () => {
    const now = Date.parse('2026-12-14T12:00:00.000Z');
    for (let attempt = 0; attempt < 8; attempt += 1) recordAdminLoginFailure(rateLimitRequest, now);

    expect(getAdminLoginRateLimit(rateLimitRequest, now)).toEqual({ allowed: false, retryAfter: 900 });
    expect(getAdminLoginRateLimit(rateLimitRequest, now + 15 * 60 * 1000)).toEqual({ allowed: true, retryAfter: 0 });
  });
});
