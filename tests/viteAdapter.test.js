import { describe, it, expect, vi, beforeEach } from 'vitest';
import { vercelApiProxyPlugin } from '../api/devProxy.js';
import etaHandler from '../api/eta.js';

vi.mock('../api/eta.js', () => ({
  default: vi.fn()
}));

describe('Vite Dev Proxy Adapter', () => {
  let plugin;
  let useMock;
  
  beforeEach(() => {
    vi.clearAllMocks();
    useMock = vi.fn();
    plugin = vercelApiProxyPlugin();
    plugin.configureServer({ middlewares: { use: useMock } });
  });

  it('registers Vercel-compatible ETA and admin API middleware', () => {
    expect(useMock).toHaveBeenCalledTimes(2);
    expect(useMock.mock.calls[0][0]).toBe('/api/eta');
    expect(typeof useMock.mock.calls[1][0]).toBe('function');
  });

  it('polyfills req.query and passes to handler (Case 1)', async () => {
    const middleware = useMock.mock.calls[0][1];
    
    const req = {
      url: '/api/eta?stopId=1&foo=bar',
      headers: { host: 'localhost:5173' }
    };
    const res = {
      setHeader: vi.fn(),
      end: vi.fn()
    };

    etaHandler.mockImplementationOnce(async (rq, rs) => {
      expect(rq.query).toEqual({ stopId: '1', foo: 'bar' });
      rs.status(200).json({ ok: true });
    });

    await middleware(req, res);
    
    expect(etaHandler).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json');
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ ok: true }));
  });

  it('routes admin API requests to the serverless handler in local dev', async () => {
    const middleware = useMock.mock.calls[1][0];
    const req = { url: '/api/admin/session', method: 'GET', headers: { host: 'localhost:5173' } };
    const res = { setHeader: vi.fn(), end: vi.fn() };
    const next = vi.fn();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.end.mock.calls[0][0]).authenticated).toBe(false);
  });

  it('passes through paths that are not serverless API routes', () => {
    const middleware = useMock.mock.calls[1][0];
    const next = vi.fn();
    middleware({ url: '/admin', headers: { host: 'localhost:5173' } }, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('handles errors gracefully in the proxy', async () => {
    const middleware = useMock.mock.calls[0][1];
    
    const req = { url: '/api/eta', headers: { host: 'localhost:5173' } };
    const res = { setHeader: vi.fn(), end: vi.fn() };

    etaHandler.mockRejectedValueOnce(new Error('Handler crashed'));

    await middleware(req, res);
    
    expect(res.statusCode).toBe(500);
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Local proxy error.' }));
  });
});
