import { afterEach, describe, expect, it, vi } from 'vitest';
import { readAlertsDocument, writeAlertsDocument } from '../lib/alertsRepository.js';

const config = {
  owner: 'TheSorian',
  repo: 'private-alerts',
  token: 'unit-test-token',
  branch: 'main'
};

const document = {
  version: 1,
  updatedAt: '2026-12-14T12:00:00.000Z',
  alerts: [{
    id: 'roadworks-l2',
    title: 'Obras en L2',
    description: 'Parada provisional.',
    severity: 'warning',
    lines: ['L2'],
    status: 'draft',
    startsAt: null,
    endsAt: null,
    source: 'manual',
    sourceUrl: null,
    updatedAt: '2026-12-14T12:00:00.000Z'
  }]
};

function githubResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

function githubFile(doc, sha = 'old-sha') {
  return {
    type: 'file',
    sha,
    content: Buffer.from(JSON.stringify(doc), 'utf8').toString('base64')
  };
}

function privateRepoMetadata() {
  return { private: true };
}

afterEach(() => vi.unstubAllGlobals());

describe('GitHub alerts repository', () => {
  it('reads and validates the JSON file from the configured branch', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(githubResponse(200, privateRepoMetadata()))
      .mockResolvedValueOnce(githubResponse(200, githubFile(document)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await readAlertsDocument(config);
    expect(result.document.alerts[0].id).toBe('roadworks-l2');
    expect(result.sha).toBe('old-sha');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.github.com/repos/TheSorian/private-alerts');
    const url = new URL(fetchMock.mock.calls[1][0]);
    expect(url.searchParams.get('ref')).toBe('main');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer unit-test-token');
  });

  it('refuses to read or write from a public GitHub repository', async () => {
    const fetchMock = vi.fn().mockResolvedValue(githubResponse(200, { private: false }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(readAlertsDocument(config)).rejects.toMatchObject({ statusCode: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('starts a new private repository with an empty notices list', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(githubResponse(200, privateRepoMetadata()))
      .mockResolvedValueOnce(githubResponse(404, { message: 'Not Found' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await readAlertsDocument(config);
    expect(result.sha).toBe('');
    expect(result.document.alerts).toEqual([]);
  });

  it('creates the first private storage file without a SHA and returns its new revision', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(githubResponse(200, privateRepoMetadata()))
      .mockResolvedValueOnce(githubResponse(404, { message: 'Not Found' }))
      .mockResolvedValueOnce(githubResponse(201, {
        content: { sha: 'created-sha' },
        commit: { sha: 'commit-sha' }
      }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await writeAlertsDocument(config, document, '', 'Soria Admin');
    expect(result).toEqual({ sha: 'created-sha', commitSha: 'commit-sha' });
    const requestBody = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(requestBody).not.toHaveProperty('sha');
    expect(requestBody.branch).toBe('main');
    expect(Buffer.from(requestBody.content, 'base64').toString('utf8')).toContain('"status": "draft"');
  });

  it('rejects a stale revision before attempting a GitHub write', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(githubResponse(200, privateRepoMetadata()))
      .mockResolvedValueOnce(githubResponse(200, githubFile(document, 'current-sha')));
    vi.stubGlobal('fetch', fetchMock);

    await expect(writeAlertsDocument(config, document, 'stale-sha', 'Soria Admin'))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
