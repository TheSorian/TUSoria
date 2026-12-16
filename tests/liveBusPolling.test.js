import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAllLiveBuses, HUB_STOP_IDS } from '../src/services/avanzaApi.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('live bus hub polling', () => {
  it('keeps usable partial results when at least one hub answers', async () => {
    const fetchMock = vi.fn(async url => {
      if (String(url).includes('stopId=1')) {
        return { ok: true, json: async () => ({ jsontraffics2: '[]' }) };
      }
      return { ok: false, status: 502 };
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAllLiveBuses()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(HUB_STOP_IDS.length);
  });

  it('throws when every hub is unavailable so the caller can back off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502 })));
    await expect(getAllLiveBuses()).rejects.toThrow('No se pudo consultar ningún punto de referencia');
  });

  it('aborts all hub requests when the page is hidden or the provider unmounts', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => {
      controller.abort();
      throw new Error('request aborted');
    }));

    await expect(getAllLiveBuses({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
