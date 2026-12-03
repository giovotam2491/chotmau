import crypto from 'node:crypto';

export const SESSION_COOKIE = 'chotmau_sid';

const ARGON2_DEFAULT = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

export function hashPassword(password: unknown) {
  const salt = crypto.randomBytes(16);
  if (typeof crypto.argon2Sync === 'function') {
    const derived = crypto.argon2Sync('argon2id', {
      message: String(password),
      nonce: salt,
      ...ARGON2_DEFAULT,
    });
    return `argon2id$${ARGON2_DEFAULT.memory}$${ARGON2_DEFAULT.passes}$${ARGON2_DEFAULT.parallelism}$${salt.toString('hex')}$${derived.toString('hex')}`;
  }
  const saltHex = salt.toString('hex');
  const derived = crypto.scryptSync(String(password), saltHex, 64).toString('hex');
  return `${saltHex}:${derived}`;
}

export function needsPasswordRehash(storedHash: unknown) {
  if (!storedHash || typeof crypto.argon2Sync !== 'function') return false;
  return !String(storedHash).startsWith(`argon2id$${ARGON2_DEFAULT.memory}$`);
}

export function verifyPassword(password: unknown, storedHash: unknown) {
  if (!storedHash) return false;
  const raw = String(storedHash);
  if (raw.startsWith('argon2id$')) {
    if (typeof crypto.argon2Sync !== 'function') return false;
    const parts = raw.split('$');
    if (parts.length !== 6) return false;
    const memory = Number(parts[1]);
    const passes = Number(parts[2]);
    const parallelism = Number(parts[3]);
    const nonce = Buffer.from(parts[4], 'hex');
    const storedBuf = Buffer.from(parts[5], 'hex');
    if (!Number.isFinite(memory) || !Number.isFinite(passes) || !Number.isFinite(parallelism) || storedBuf.length === 0) {
      return false;
    }
    const derived = crypto.argon2Sync('argon2id', {
      message: String(password),
      nonce,
      memory,
      passes,
      parallelism,
      tagLength: storedBuf.length,
    });
    return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
  }
  if (!raw.includes(':')) return false;
  const [salt, keyHex] = raw.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function parseCookies(cookieHeader?: string) {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function buildCookie(name: string, value: string, maxAgeSeconds = 7 * 24 * 3600, isHttps = false) {
  const securePart = isHttps ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${securePart}`;
}

export function buildSessionCookie(token: string, maxAgeSeconds = 7 * 24 * 3600, isHttps = false) {
  return buildCookie(SESSION_COOKIE, token, maxAgeSeconds, isHttps);
}

export function buildClearSessionCookie(isHttps = false) {
  return buildCookie(SESSION_COOKIE, '', 0, isHttps);
}

export function signHmacValue(value: string, secret: string) {
  const sig = crypto.createHmac('sha256', secret).update(value).digest('hex');
  return `${value}.${sig}`;
}

export function verifyHmacValue(signedValue: string, secret: string) {
  if (!signedValue || !signedValue.includes('.')) return null;
  const idx = signedValue.lastIndexOf('.');
  const val = signedValue.slice(0, idx);
  const sig = signedValue.slice(idx + 1);
  const expected = crypto.createHmac('sha256', secret).update(val).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || a.length === 0) return null;
  return crypto.timingSafeEqual(a, b) ? val : null;
}

/**
 * Simple in-memory sliding-window rate limiter per IP + bucket.
 */
export function createRateLimiter({ windowMs, max }: { windowMs: number; max: number }) {
  const hits = new Map<string, number[]>();
  return function checkLimit(key: string) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const list = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (list.length >= max) {
      hits.set(key, list);
      return false;
    }
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) {
      for (const [k, arr] of hits.entries()) {
        if (!arr.some((ts) => ts > cutoff)) hits.delete(k);
      }
    }
    return true;
  };
}
