import crypto from 'node:crypto';
import { buildCookie, hashPassword, parseCookies, verifyPassword } from './auth.js';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const sessionSeconds = 7 * 86400;

function base32(bytes) {
  const bits = [...bytes].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map(group => alphabet[parseInt(group.padEnd(5, '0'), 2)]).join('');
}

function verifyCode(secret, code, lastStep) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(Date.now() / 30000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate <= lastStep) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(candidate));
    const digest = crypto.createHmac('sha1', secret).update(counter).digest();
    const number = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
    if (crypto.timingSafeEqual(Buffer.from(String(number % 1000000).padStart(6, '0')), Buffer.from(code))) return candidate;
  }
  return null;
}

function fail(message, statusCode = 403) {
  throw Object.assign(new Error(message), { statusCode });
}

export function createAdminAuth(db) {
  if (db.engine !== 'postgres') db.exec(`
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id INTEGER PRIMARY KEY CHECK(id = 1), username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, secret BLOB NOT NULL, last_step INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, account_id INTEGER NOT NULL REFERENCES admin_accounts(id),
      device TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_recovery (
      code_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES admin_accounts(id)
    );
  `);
  let pending;
  const configured = () => Boolean(db.prepare('SELECT 1 FROM admin_accounts LIMIT 1').get());
  function session(req) {
    const token = parseCookies(req.headers.cookie).chotmau_admin;
    if (!token) return null;
    return db.prepare('SELECT s.id, a.username FROM admin_sessions s JOIN admin_accounts a ON a.id=s.account_id WHERE token_hash=? AND expires>?').get(hash(token), Date.now());
  }
  function issue(req, https) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    db.prepare('DELETE FROM admin_sessions WHERE expires<=?').run(now);
    db.prepare('INSERT INTO admin_sessions VALUES (?,?,1,?,?,?)').run(crypto.randomUUID(), hash(token), String(req.headers['user-agent'] || 'Thiết bị').slice(0,200), now, now + sessionSeconds * 1000);
    return buildCookie('chotmau_admin', token, sessionSeconds, https);
  }
  return { configured, session,
    begin() {
      if (configured()) fail('Tài khoản quản trị đã được thiết lập.');
      pending = { token: crypto.randomBytes(32).toString('hex'), secret: crypto.randomBytes(20), expires: Date.now() + 600000 };
      return { token: pending.token, secret: base32(pending.secret) };
    },
    enroll(body, req, https) {
      if (configured() || !pending || pending.expires <= Date.now() || pending.token !== body.token) fail('Phiên thiết lập đã hết hiệu lực.');
      const username = String(body.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._@+-]{3,100}$/.test(username) || typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 256) fail('Tên đăng nhập cần 3–100 ký tự. Mật khẩu cần 12–256 ký tự.',400);
      const step = verifyCode(pending.secret, String(body.code || ''), -1);
      if (step === null) fail('Mã xác thực chưa đúng.');
      const recovery = Array.from({length: 6}, () => crypto.randomBytes(10).toString('hex'));
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO admin_accounts VALUES (1,?,?,?,?)').run(username, hashPassword(body.password), pending.secret, step);
        for (const code of recovery) db.prepare('INSERT INTO admin_recovery VALUES (?,1)').run(hash(code));
        const cookie = issue(req, https);
        db.exec('COMMIT');
        pending = null;
        return { cookie, recovery };
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    },
    login(body, req, https) {
      const account = db.prepare('SELECT * FROM admin_accounts WHERE username=?').get(String(body.username || '').trim().toLowerCase());
      const denied = () => fail('Thông tin đăng nhập hoặc mã xác thực chưa đúng.');
      if (!account || typeof body.password !== 'string' || body.password.length > 256 || !verifyPassword(body.password, account.password_hash)) denied();
      const code = String(body.code || '').trim();
      const step = verifyCode(account.secret, code, account.last_step);
      const consumed = step === null
        ? db.prepare('DELETE FROM admin_recovery WHERE code_hash=? AND account_id=1').run(hash(code.toLowerCase()))
        : db.prepare('UPDATE admin_accounts SET last_step=? WHERE id=1 AND last_step<?').run(step,step);
      if (!consumed.changes) denied();
      return issue(req, https);
    }
  };
}
