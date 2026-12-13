import { HttpError } from './http-error.js';
import type http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

export const MEDIA_SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, no-store',
};

export const HTML_SEC_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "frame-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://img.vietqr.io",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function sendJson(res: http.ServerResponse, status: number, data: unknown, extraHeaders: http.OutgoingHttpHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendError(res: http.ServerResponse, status: number, message: string, code?: string) {
  sendJson(res, status, { error: message, ...(code ? { code } : {}) });
}

function readRawBody(req: http.IncomingMessage, maxBytes: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(400, 'Dữ liệu tải lên vượt quá giới hạn cho phép'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function streamUploadToFile(
  req: http.IncomingMessage,
  destPath: string,
  maxBytes: number,
  exceedError?: () => Error
) {
  return new Promise<number>((resolve, reject) => {
    let size = 0;
    let settled = false;
    const ws = fs.createWriteStream(destPath);

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      const finishFail = () => {
        fs.rmSync(destPath, { force: true });
        reject(err);
      };
      if (ws.closed) {
        finishFail();
      } else {
        ws.once('close', finishFail);
        ws.destroy();
      }
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        fail(exceedError ? exceedError() : new HttpError(400, 'File tải lên vượt quá giới hạn 25MB'));
        return;
      }
      if (!ws.write(chunk)) {
        req.pause();
        ws.once('drain', () => {
          if (!settled) req.resume();
        });
      }
    });

    req.on('end', () => {
      if (settled) return;
      ws.end(() => {
        if (settled) return;
        settled = true;
        resolve(size);
      });
    });

    req.on('error', fail);
    ws.on('error', fail);
  });
}

export async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const buf = await readRawBody(req, 1_000_000);
  if (buf.length === 0) return {};
  try {
    const body: unknown = JSON.parse(buf.toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'Dữ liệu JSON không hợp lệ');
  }
}

export function validateUploadedFile(ext: string, filePath: string) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (stat.size === 0) throw new HttpError(400, 'File ảnh rỗng');

    if (ext === '.svg') {
      if (stat.size > 2 * 1024 * 1024) throw new HttpError(400, 'File SVG tối đa 2MB');
      const text = fs.readFileSync(filePath, 'utf8');
      if (!/<svg[\s>]/i.test(text)) throw new HttpError(400, 'File SVG không hợp lệ');
      if (/<script[\s>/]|<foreignObject[\s>/]|javascript\s*:|(?:^|[\s/"'>])on[a-z]+\s*=/i.test(text)) {
        throw new HttpError(400, 'File SVG chứa mã nhúng không được phép');
      }
      return;
    }

    const head = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, head, 0, 16, 0);
    if (ext === '.png') {
      const ok = stat.size >= 24
        && bytesRead >= 12
        && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
        && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
      if (!ok) throw new HttpError(400, 'File PNG không hợp lệ');
      return;
    }
    if (ext === '.jpg') {
      const ok = bytesRead >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!ok) throw new HttpError(400, 'File JPG không hợp lệ');
      return;
    }
    if (ext === '.gif') {
      if (bytesRead < 4 || head.subarray(0, 4).toString('ascii') !== 'GIF8') throw new HttpError(400, 'File GIF không hợp lệ');
      return;
    }
    if (ext === '.webp') {
      const riff = head.subarray(0, 4).toString('ascii');
      const webp = head.subarray(8, 12).toString('ascii');
      if (bytesRead < 12 || riff !== 'RIFF' || webp !== 'WEBP') throw new HttpError(400, 'File WebP không hợp lệ');
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function serveFile(res: http.ServerResponse, filePath: string, extraHeaders: http.OutgoingHttpHeaders = {}, method = 'GET') {
  const stream = fs.createReadStream(filePath);
  res.once('close', () => stream.destroy());
  stream.on('error', (err) => {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy(err);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });
  stream.once('open', (fd) => {
    fs.fstat(fd, (err, stat) => {
      if (res.destroyed) return;
      if (err || !stat.isFile()) {
        stream.destroy();
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
        ...extraHeaders,
      });
      if (method === 'HEAD') {
        stream.destroy();
        res.end();
        return;
      }
      stream.pipe(res);
    });
  });
}

export function safeResolve(baseDir: string, reqPath: string) {
  const base = path.resolve(baseDir);
  const clean = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(base, '.' + path.sep + clean);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

export function loadOrCreateSecret(dataDir: string) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const secretPath = path.join(dataDir, '.secret');
  if (fs.existsSync(secretPath)) {
    return fs.readFileSync(secretPath, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, secret, { encoding: 'utf8', mode: 0o600 });
  return secret;
}

export function getClientIp(req: http.IncomingMessage) {
  if (process.env.TRUST_PROXY === '1') {
    const hops = String(req.headers['x-forwarded-for'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function loadOrCreateAdminKey(dataDir: string, overrideKey = '') {
  if (overrideKey) return String(overrideKey).trim();
  if (process.env.ADMIN_KEY) return String(process.env.ADMIN_KEY).trim();
  const keyPath = path.join(dataDir, '.admin_key');
  if (fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf8').trim();
  }
  const key = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(keyPath, key, { encoding: 'utf8', mode: 0o600 });
  return key;
}

export function verifySecretConstantTime(candidate: string, expected: string) {
  const a = Buffer.from(String(candidate || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sendCsv(res: http.ServerResponse, filename: string, headers: string[], rows: unknown[][]) {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const buf = Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}
