import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import adminAuthHandler from '../api/admin/auth.js';
import { clearAdminLoginFailures } from '../lib/adminAuth.js';

const ENV_KEYS = ['ADMIN_PASSWORD', 'ADMIN_APP_ORIGIN', 'ADMIN_SESSION_SECRET'];
const ADDRESS = '198.51.100.41';
let previousEnv;

function makeResponse() {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    getHeader: name => headers[name],
    setHeader(name, value) { headers[name] = value; },
    end: vi.fn(function end(body) { this.body = body; })
  };
}

function loginRequest(password, overrides = {}) {
  return {
    method: 'POST',
    headers: {
      origin: 'https://tusoria.example',
      'content-type': 'application/json',
      'x-forwarded-for': ADDRESS
    },
    body: { password },
    ...overrides
  };
}

beforeEach(() => {
  previousEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  process.env.ADMIN_PASSWORD = 'a-test-admin-password-longer-than-32-characters';
  process.env.ADMIN_APP_ORIGIN = 'https://tusoria.example';
  process.env.ADMIN_SESSION_SECRET = 'a-test-session-secret-longer-than-32-characters';
  clearAdminLoginFailures(loginRequest(''));
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  clearAdminLoginFailures(loginRequest(''));
});

describe('admin password login API', () => {
  it('creates a signed admin session after a successful password check', async () => {
    const res = makeResponse();
    await adminAuthHandler(loginRequest(process.env.ADMIN_PASSWORD), res);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
    expect(res.headers['Set-Cookie']).toHaveLength(1);
    expect(res.headers['Set-Cookie'][0]).toContain('tusoria_admin_session=');
    expect(res.headers['Set-Cookie'][0]).toContain('HttpOnly');
    expect(res.headers['Set-Cookie'][0]).toContain('Secure');
    expect(res.headers['Set-Cookie'][0]).toContain('SameSite=Lax');
    expect(res.body).not.toContain(process.env.ADMIN_PASSWORD);
  });

  it('rejects an incorrect password without issuing a session cookie', async () => {
    const res = makeResponse();
    await adminAuthHandler(loginRequest('incorrect-password'), res);

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body).error).toMatch(/contraseña no es correcta/i);
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });

  it('rejects cross-origin login requests', async () => {
    const res = makeResponse();
    await adminAuthHandler(loginRequest(process.env.ADMIN_PASSWORD, {
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json', 'x-forwarded-for': ADDRESS }
    }), res);

    expect(res.statusCode).toBe(403);
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });

  it('returns a configuration error instead of accepting a weak password', async () => {
    process.env.ADMIN_PASSWORD = 'weak';
    const res = makeResponse();
    await adminAuthHandler(loginRequest('weak'), res);

    expect(res.statusCode).toBe(503);
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });

  it('rate-limits repeated failed attempts from one address', async () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const res = makeResponse();
      await adminAuthHandler(loginRequest('wrong password'), res);
      if (attempt < 7) expect(res.statusCode).toBe(401);
      else expect(res.statusCode).toBe(429);
    }
  });
});
