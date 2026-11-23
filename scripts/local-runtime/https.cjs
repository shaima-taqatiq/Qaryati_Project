const fs = require('node:fs'),
  path = require('node:path'),
  https = require('node:https'),
  http = require('node:http'),
  crypto = require('node:crypto');
function createLocalHttps(config, frontend) {
  const key = fs.readFileSync(path.join(config.directory, 'tls-key.pem')),
    cert = fs.readFileSync(path.join(config.directory, 'tls-cert.pem'));
  const html = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
  const scriptHashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(
      (match) =>
        "'sha256-" +
        crypto.createHash('sha256').update(match[1]).digest('base64') +
        "'",
    )
    .join(' ');
  return https.createServer(
    { key, cert, minVersion: 'TLSv1.2' },
    (request, response) => {
      if (request.headers.host !== 'localhost:' + config.httpsPort) {
        response.writeHead(403);
        response.end();
        return;
      }
      let pathname;
      try {
        pathname = new URL(request.url, config.origin).pathname;
      } catch {
        response.writeHead(400);
        response.end();
        return;
      }
      if (pathname.startsWith('/api/')) {
        const headers = {
          ...request.headers,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '127.0.0.1',
        };
        delete headers.forwarded;
        delete headers['x-forwarded-host'];
        const upstream = http.request(
          {
            host: '127.0.0.1',
            port: config.apiPort,
            path: request.url,
            method: request.method,
            headers,
            timeout: 30000,
          },
          (result) => {
            response.writeHead(result.statusCode, result.headers);
            result.pipe(response);
          },
        );
        upstream.on('timeout', () => upstream.destroy());
        upstream.on('error', () => {
          if (!response.headersSent)
            response.writeHead(502, { 'Cache-Control': 'no-store' });
          response.end();
        });
        request.on('aborted', () => upstream.destroy());
        request.pipe(upstream);
        return;
      }
      if (!['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(405);
        response.end();
        return;
      }
      let file;
      try {
        file = path.resolve(
          frontend,
          '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname),
        );
      } catch {
        response.writeHead(400);
        response.end();
        return;
      }
      if (
        !file.startsWith(path.resolve(frontend) + path.sep) ||
        !fs.existsSync(file) ||
        !fs.statSync(file).isFile() ||
        fs.lstatSync(file).isSymbolicLink()
      ) {
        response.writeHead(404);
        response.end();
        return;
      }
      const types = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
        '.woff': 'font/woff',
        '.webp': 'image/webp',
        '.jpg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain',
      };
      response.writeHead(200, {
        'Content-Type': types[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'Content-Security-Policy': `default-src 'self'; script-src 'self' ${scriptHashes}; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      });
      if (request.method === 'HEAD') response.end();
      else fs.createReadStream(file).pipe(response);
    },
  );
}
module.exports = { createLocalHttps };
