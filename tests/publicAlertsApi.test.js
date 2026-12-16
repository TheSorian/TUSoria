import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import publicAlertsHandler from '../api/alerts.js';

const STORAGE_ENV_KEYS = ['ALERTS_GITHUB_TOKEN', 'ALERTS_GITHUB_REPOSITORY', 'ALERTS_GITHUB_BRANCH'];
let previousEnv;

function alert(overrides = {}) {
  return {
    id: 'active-alert',
    title: 'Obras en L2',
    description: 'Parada provisional.',
    severity: 'warning',
    lines: ['L2'],
    status: 'published',
    startsAt: null,
    endsAt: null,
    source: 'manual',
    sourceUrl: 'https://soria.avanzagrupo.com/avisos',
    updatedAt: '2026-12-14T11:00:00.000Z',
    ...overrides
  };
}

function mockGitHubMetadata() {
  return { ok: true, status: 200, json: async () => ({ private: true }) };
}

function mockGitHubFile(doc) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      type: 'file',
      sha: 'private-file-sha',
      content: Buffer.from(JSON.stringify(doc), 'utf8').toString('base64')
    })
  };
}

function makeResponse() {
  return { setHeader: vi.fn(), end: vi.fn() };
}

beforeEach(() => {
  previousEnv = Object.fromEntries(STORAGE_ENV_KEYS.map(key => [key, process.env[key]]));
  process.env.ALERTS_GITHUB_TOKEN = 'test-token';
  process.env.ALERTS_GITHUB_REPOSITORY = 'TheSorian/private-alerts';
  process.env.ALERTS_GITHUB_BRANCH = 'main';
});

afterEach(() => {
  for (const key of STORAGE_ENV_KEYS) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('public service alerts API', () => {
  it('returns only published alerts active now and never exposes drafts or the GitHub SHA', async () => {
    const now = Date.parse('2026-12-14T12:00:00.000Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const doc = {
      version: 1,
      updatedAt: '2026-12-14T11:00:00.000Z',
      alerts: [
        alert(),
        alert({ id: 'secret-draft', title: 'Private draft', status: 'draft' }),
        alert({ id: 'future', startsAt: '2026-12-15T00:00:00.000Z' }),
        alert({ id: 'expired', endsAt: '2026-12-14T11:59:59.000Z' })
      ]
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockGitHubMetadata())
      .mockResolvedValueOnce(mockGitHubFile(doc));
    vi.stubGlobal('fetch', fetchMock);
    const res = makeResponse();

    await publicAlertsHandler({ method: 'GET' }, res);

    expect(res.statusCode).toBe(200);
    const payload = JSON.parse(res.end.mock.calls[0][0]);
    expect(payload.alerts.map(item => item.id)).toEqual(['active-alert']);
    expect(payload.alerts[0]).not.toHaveProperty('source');
    expect(payload).not.toHaveProperty('sha');
    expect(JSON.stringify(payload)).not.toContain('Private draft');
    expect(res.setHeader).toHaveBeenCalledWith('Access-Control-Allow-Origin', '*');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', expect.stringContaining('s-maxage=60'));
  });

  it('caps CDN freshness at an alert start or expiry boundary', async () => {
    const now = Date.parse('2026-12-14T12:00:00.000Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const doc = {
      version: 1,
      updatedAt: new Date(now).toISOString(),
      alerts: [alert({ endsAt: '2026-12-14T12:00:29.000Z' })]
    };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(mockGitHubMetadata())
      .mockResolvedValueOnce(mockGitHubFile(doc)));
    const res = makeResponse();

    await publicAlertsHandler({ method: 'GET' }, res);

    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', expect.stringContaining('s-maxage=29'));
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', expect.stringContaining('stale-while-revalidate=0'));
  });

  it('serves an empty public seed with a visible warning until private storage is configured', async () => {
    delete process.env.ALERTS_GITHUB_TOKEN;
    delete process.env.ALERTS_GITHUB_REPOSITORY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = makeResponse();

    await publicAlertsHandler({ method: 'GET' }, res);

    expect(res.statusCode).toBe(200);
    const payload = JSON.parse(res.end.mock.calls[0][0]);
    expect(payload.alerts).toEqual([]);
    expect(payload.warning).toContain('no está configurada');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects unsupported methods without calling GitHub', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = makeResponse();

    await publicAlertsHandler({ method: 'PUT' }, res);

    expect(res.statusCode).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
