import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import adminAlertsHandler from '../api/admin/alerts.js';
import { ADMIN_SESSION_COOKIE, createAdminSession, getAdminConfig } from '../lib/adminAuth.js';

const ENV_KEYS = [
  'ADMIN_PASSWORD',
  'ADMIN_APP_ORIGIN',
  'ADMIN_SESSION_SECRET',
  'ALERTS_GITHUB_TOKEN',
  'ALERTS_GITHUB_REPOSITORY',
  'ALERTS_GITHUB_BRANCH'
];
let previousEnv;

function makeResponse() {
  return { setHeader: vi.fn(), end: vi.fn() };
}

function githubResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function authenticatedRequest(overrides = {}) {
  const config = getAdminConfig();
  const token = createAdminSession('admin', config);
  return {
    method: 'GET',
    headers: { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`, origin: 'https://tusoria.example' },
    ...overrides
  };
}

beforeEach(() => {
  previousEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  process.env.ADMIN_PASSWORD = 'a-test-admin-password-longer-than-32-characters';
  process.env.ADMIN_APP_ORIGIN = 'https://tusoria.example';
  process.env.ADMIN_SESSION_SECRET = 'a-test-session-secret-longer-than-32-characters';
  process.env.ALERTS_GITHUB_TOKEN = 'test-token';
  process.env.ALERTS_GITHUB_REPOSITORY = 'owner/private-alerts';
  process.env.ALERTS_GITHUB_BRANCH = 'main';
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  vi.unstubAllGlobals();
});

describe('admin alerts API authorization', () => {
  it('does not expose the private document without an authenticated session', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = makeResponse();

    await adminAlertsHandler({ method: 'GET', headers: {} }, res);

    expect(res.statusCode).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects cross-origin writes even when the session is valid', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const req = authenticatedRequest({
      method: 'PUT',
      headers: { ...authenticatedRequest().headers, origin: 'https://attacker.example' },
      body: { alerts: [], expectedSha: '' }
    });
    const res = makeResponse();

    await adminAlertsHandler(req, res);

    expect(res.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validates, creates, and commits an authorized first save', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(githubResponse(200, { private: true }))
      .mockResolvedValueOnce(githubResponse(404, { message: 'Not Found' }))
      .mockResolvedValueOnce(githubResponse(201, {
        content: { sha: 'new-file-sha' },
        commit: { sha: 'new-commit-sha' }
      }));
    vi.stubGlobal('fetch', fetchMock);
    const req = authenticatedRequest({
      method: 'PUT',
      body: { alerts: [], expectedSha: '' }
    });
    const res = makeResponse();

    await adminAlertsHandler(req, res);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({ ok: true, sha: 'new-file-sha' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
