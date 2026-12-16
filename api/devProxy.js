import etaHandler from './eta.js';
import adminAuthHandler from './admin/auth.js';
import adminSessionHandler from './admin/session.js';
import adminAlertsHandler from './admin/alerts.js';
import publicAlertsHandler from './alerts.js';

const ADMIN_HANDLERS = new Map([
  ['/api/alerts', publicAlertsHandler],
  ['/api/admin/auth', adminAuthHandler],
  ['/api/admin/session', adminSessionHandler],
  ['/api/admin/alerts', adminAlertsHandler]
]);

function addVercelResponseHelpers(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  };
}

async function readRequestBody(req, limit = 100_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) {
      const error = new Error('El cuerpo de la petición supera el tamaño permitido.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function executeHandler(handler, req, res) {
  try {
    const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    req.query = Object.fromEntries(url.searchParams);
    addVercelResponseHelpers(res);

    if ((req.method === 'PUT' || req.method === 'POST') && req.body === undefined) {
      const bodyLimit = req.method === 'POST' ? 10_000 : 100_000;
      req.body = await readRequestBody(req, bodyLimit);
    }

    await handler(req, res);
  } catch (error) {
    console.error('[Vite API proxy] handler error:', error);
    if (!res.headersSent) {
      res.statusCode = error.statusCode || 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: error.statusCode === 413 ? error.message : 'Local proxy error.' }));
    }
  }
}

/**
 * Polyfills Vercel serverless handlers while running the Vite development server.
 * The production deployment still uses Vercel's native /api file-based routing.
 */
export function vercelApiProxyPlugin() {
  return {
    name: 'vercel-api-proxy',
    configureServer(server) {
      server.middlewares.use('/api/eta', (req, res) => executeHandler(etaHandler, req, res));
      server.middlewares.use((req, res, next) => {
        let pathname = '';
        try {
          pathname = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`).pathname;
        } catch {
          return next();
        }
        const handler = ADMIN_HANDLERS.get(pathname);
        if (!handler) return next();
        return executeHandler(handler, req, res);
      });
    }
  };
}
