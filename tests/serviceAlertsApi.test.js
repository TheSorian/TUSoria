import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchServiceAlertsData } from '../src/services/avanzaApi';

function response(payload, options = {}) {
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    json: async () => payload
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('service alerts client', () => {
  it('loads and filters the public API response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      updatedAt: '2026-12-14T10:00:00.000Z',
      alerts: [
        { id: 'published', status: 'published', startsAt: null, endsAt: null },
        { id: 'draft', status: 'draft', startsAt: null, endsAt: null }
      ]
    }));
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchServiceAlertsData();

    expect(fetchMock).toHaveBeenCalledWith('/api/alerts', { cache: 'default', signal: undefined });
    expect(data.updatedAt).toBe('2026-12-14T10:00:00.000Z');
    expect(data.alerts.map(alert => alert.id)).toEqual(['published']);
  });

  it('surfaces API errors rather than treating them as an empty service', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: 'Not configured' }, { ok: false, status: 503 })));

    await expect(fetchServiceAlertsData()).rejects.toThrow('Not configured');
  });
});
