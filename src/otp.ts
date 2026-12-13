import crypto from 'node:crypto';
import type net from 'node:net';
import tls from 'node:tls';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface OtpEmailMessage {
  to: string;
  workspaceName: string;
  code: string;
  expiresMinutes: number;
  idempotencyKey?: string;
}

export interface SmtpOtpMailerOptions {
  host?: string;
  port?: number;
  user: string;
  pass: string;
  from?: string;
  timeoutMs?: number;
  connectSocket?: (host: string, port: number) => net.Socket;
}

export interface LiveOtpMailerOptions {
  provider?: 'smtp' | 'resend';
  apiKey?: string;
  from?: string;
  templateId?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  baseDelayMs?: number;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpConnectSocket?: (host: string, port: number) => net.Socket;
}

export interface OtpMailer {
  sendOtpEmail(msg: OtpEmailMessage): Promise<void>;
}

export function generateNumericOtp() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashOtpCode(challengeId: string, code: string) {
  return crypto.createHash('sha256').update(`${challengeId}:${String(code || '').trim()}`).digest('hex');
}

export function verifyOtpHash(challengeId: string, candidate: string, expectedHex: string) {
  const actual = Buffer.from(hashOtpCode(challengeId, candidate), 'hex');
  const expected = Buffer.from(String(expectedHex || ''), 'hex');
  if (actual.length === 0 || actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function isDeliverableEmail(email: unknown) {
  const raw = String(email || '');
  if (/[\r\n\0]/.test(raw)) return false;
  const clean = raw.trim().toLowerCase();
  if (!clean || clean.length > 250) return false;
  if (!/^[^\s@<>",;\\]+@[^\s@<>",;\\]+\.[^\s@<>",;\\]+$/.test(clean)) return false;
  return !clean.endsWith('.local');
}

export function encodeBase32(bytes: Uint8Array) {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) || [])
    .map((group) => BASE32_ALPHABET[parseInt(group.padEnd(5, '0'), 2)])
    .join('');
}

export function buildOtpAuthUri({ accountLabel, issuer = 'ChotMau', secretBase32 }: { accountLabel: string; issuer?: string; secretBase32: string }) {
  const encIssuer = encodeURIComponent(issuer);
  const encAccount = encodeURIComponent(accountLabel);
  return `otpauth://totp/${encIssuer}:${encAccount}?secret=${encodeURIComponent(secretBase32)}&issuer=${encIssuer}&digits=6&period=30`;
}

export function generateTotpSecret(accountLabel: string) {
  const secret = crypto.randomBytes(20);
  const secretBase32 = encodeBase32(secret);
  return {
    secret,
    secretBase32,
    otpauthUrl: buildOtpAuthUri({ accountLabel, secretBase32 }),
  };
}

export function verifyTotpCode(secret: Uint8Array, code: string, lastStep: number) {
  const clean = String(code || '').trim();
  if (!/^\d{6}$/.test(clean)) return null;
  const step = Math.floor(Date.now() / 30000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate <= lastStep) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(candidate));
    const digest = crypto.createHmac('sha1', secret).update(counter).digest();
    const num = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
    const expected = String(num % 1_000_000).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      return candidate;
    }
  }
  return null;
}

export function generateRecoveryCodes(count = 6) {
  return Array.from({ length: count }, () => crypto.randomBytes(10).toString('hex'));
}

export function hashRecoveryCode(code: string) {
  return crypto.createHash('sha256').update(String(code || '').trim().toLowerCase()).digest('hex');
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeMimeWord(s: string) {
  return `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

function wrapBase64(buf: Buffer) {
  return (buf.toString('base64').match(/.{1,76}/g) || []).join('\r\n');
}

function extractEnvelopeEmail(raw: string) {
  const clean = String(raw || '').replace(/[\r\n\0]+/g, '').trim();
  const bracket = clean.match(/<([^<>]+)>/);
  const addr = (bracket ? bracket[1] : clean).trim();
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(addr)) {
    throw new Error('Địa chỉ email SMTP không hợp lệ');
  }
  return addr;
}

function createSmtpReader(socket: net.Socket, timeoutMs: number) {
  let buffer = '';
  const lines: string[] = [];
  let waiting: ((err?: Error) => void) | null = null;
  let endedErr: Error | null = null;

  const wake = (err?: Error) => {
    const cb = waiting;
    waiting = null;
    cb?.(err);
  };

  socket.setEncoding('utf8');
  socket.setTimeout(timeoutMs);
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    let idx: number;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      lines.push(line);
    }
    if (lines.length > 0) wake();
  });
  socket.on('error', (err) => {
    endedErr = err instanceof Error ? err : new Error(String(err));
    wake(endedErr);
  });
  socket.on('timeout', () => {
    endedErr = new Error('Kết nối máy chủ SMTP hết thời gian chờ');
    socket.destroy();
    wake(endedErr);
  });
  socket.on('close', () => {
    endedErr = endedErr || new Error('Kết nối SMTP đã đóng đột ngột');
    wake(endedErr);
  });

  const nextLine = (): Promise<string> =>
    new Promise((resolve, reject) => {
      if (lines.length > 0) return resolve(lines.shift()!);
      if (endedErr) return reject(endedErr);
      waiting = (err) => {
        if (lines.length > 0) resolve(lines.shift()!);
        else reject(err || endedErr || new Error('Mất kết nối SMTP'));
      };
    });

  return {
    async readResponse(): Promise<{ code: number; text: string }> {
      const collected: string[] = [];
      while (true) {
        const line = await nextLine();
        collected.push(line);
        const m = line.match(/^(\d{3})([ -]|$)(.*)$/);
        if (!m) {
          throw new Error(`Phản hồi SMTP không hợp lệ: ${line.slice(0, 120)}`);
        }
        if (m[2] !== '-') {
          return { code: Number(m[1]), text: collected.join(' | ') };
        }
      }
    },
  };
}

export function smtpOtpMailer(options: SmtpOtpMailerOptions): OtpMailer {
  const host = String(options.host || 'smtp.gmail.com').replace(/[\r\n]+/g, '').trim();
  const port = Number(options.port || 465);
  const user = String(options.user || '').replace(/[\r\n]+/g, '').trim();
  const rawPass = String(options.pass || '').replace(/[\r\n]+/g, '').trim();
  const pass = host.toLowerCase() === 'smtp.gmail.com' ? rawPass.replace(/\s+/g, '') : rawPass;
  const fromRaw = String(options.from || `ChốtMẫu <${user}>`).replace(/[\r\n]+/g, ' ').trim();
  const timeoutMs = Math.max(1000, Math.min(30000, Number(options.timeoutMs ?? 10000)));
  if (!host || !Number.isInteger(port) || port <= 0) {
    throw new Error('Cấu hình SMTP host/port không hợp lệ');
  }
  if (!user || !pass) {
    throw new Error('Thiếu SMTP_USER hoặc SMTP_PASS');
  }

  return {
    async sendOtpEmail({ to, workspaceName, code, expiresMinutes }) {
      const envelopeFrom = extractEnvelopeEmail(fromRaw);
      const envelopeTo = extractEnvelopeEmail(to);
      const cleanWorkspace = String(workspaceName || '').replace(/[\r\n]+/g, ' ').trim();
      const cleanCode = String(code || '').replace(/[\r\n]+/g, '').trim();
      const safeExp = Math.max(1, Math.floor(Number(expiresMinutes || 10)));

      const ltIdx = fromRaw.indexOf('<');
      const displayRaw = ltIdx > 0 ? fromRaw.slice(0, ltIdx).trim().replace(/^["']|["']$/g, '') : '';
      const formattedFrom = displayRaw ? `${encodeMimeWord(displayRaw)} <${envelopeFrom}>` : `<${envelopeFrom}>`;
      const subjectLine = encodeMimeWord(`[ChốtMẫu] Mã OTP đặt lại mật khẩu: ${cleanCode}`);
      const boundary = `cm_${crypto.randomBytes(12).toString('hex')}`;
      const domainPart = envelopeFrom.split('@')[1] || 'chotmau.local';
      const msgId = `<${crypto.randomUUID()}@${domainPart}>`;

      const plainText = [
        '[ChốtMẫu] Mã xác thực đặt lại mật khẩu',
        '',
        `Xin chào xưởng "${cleanWorkspace}",`,
        `Mã OTP 6 số để đặt lại mật khẩu của bạn là: ${cleanCode}`,
        '',
        `Mã có hiệu lực trong ${safeExp} phút. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`,
        'Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.',
      ].join('\n');

      const htmlBody = [
        '<!doctype html>',
        '<html lang="vi">',
        '<body style="margin:0;padding:24px;background-color:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;color:#111827;">',
        '<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;">',
        '<p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#4b5563;text-transform:uppercase;letter-spacing:0.04em;">ChốtMẫu</p>',
        '<h1 style="margin:0 0 16px;font-size:20px;line-height:1.4;color:#111827;">Mã xác thực đặt lại mật khẩu</h1>',
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">Xin chào xưởng <strong>${escapeHtml(cleanWorkspace)}</strong>, mã OTP 6 số để đặt lại mật khẩu của bạn là:</p>`,
        `<div style="margin:20px 0;padding:16px;background:#f3f4f6;border-radius:8px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#111827;">${escapeHtml(cleanCode)}</div>`,
        `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4b5563;">Mã có hiệu lực trong <strong>${safeExp} phút</strong>. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.</p>`,
        '<p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.</p>',
        '</div>',
        '</body>',
        '</html>',
      ].join('');

      const mimeMessage = [
        `From: ${formattedFrom}`,
        `To: <${envelopeTo}>`,
        `Subject: ${subjectLine}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: ${msgId}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(plainText, 'utf8')),
        `--${boundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(htmlBody, 'utf8')),
        `--${boundary}--`,
        '',
      ].join('\r\n');

      const socket = options.connectSocket
        ? options.connectSocket(host, port)
        : tls.connect({ host, port, servername: host });
      const reader = createSmtpReader(socket, timeoutMs);
      const writeSmtp = (payload: string) =>
        new Promise<void>((resolve, reject) => {
          socket.write(payload, 'utf8', (err) => (err ? reject(err) : resolve()));
        });
      const expectCode = async (allowed: number[]) => {
        const resp = await reader.readResponse();
        if (!allowed.includes(resp.code)) {
          throw new Error(`SMTP ${resp.code}: ${resp.text.slice(0, 160)}`);
        }
        return resp;
      };

      try {
        await expectCode([220]);
        await writeSmtp('EHLO chotmau.local\r\n');
        await expectCode([250]);
        const authToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
        await writeSmtp(`AUTH PLAIN ${authToken}\r\n`);
        await expectCode([235]);
        await writeSmtp(`MAIL FROM:<${envelopeFrom}>\r\n`);
        await expectCode([250]);
        await writeSmtp(`RCPT TO:<${envelopeTo}>\r\n`);
        await expectCode([250, 251]);
        await writeSmtp('DATA\r\n');
        await expectCode([354]);
        await writeSmtp(`${mimeMessage}\r\n.\r\n`);
        await expectCode([250]);
        try {
          await writeSmtp('QUIT\r\n');
          await reader.readResponse();
        } catch {}
      } finally {
        socket.destroy();
      }
    },
  };
}

export function liveOtpMailer(options: LiveOtpMailerOptions = {}): OtpMailer | null {
  const provider = String(options.provider ?? process.env.OTP_MAILER_PROVIDER ?? '').trim().toLowerCase();
  const smtpUser = String(options.smtpUser ?? process.env.SMTP_USER ?? '').trim();
  const smtpPass = String(options.smtpPass ?? process.env.SMTP_PASS ?? '').trim();
  if (provider !== 'resend' && smtpUser && smtpPass) {
    return smtpOtpMailer({
      host: options.smtpHost ?? process.env.SMTP_HOST,
      port: Number(options.smtpPort ?? process.env.SMTP_PORT ?? 465),
      user: smtpUser,
      pass: smtpPass,
      from: options.from ?? process.env.SMTP_FROM,
      connectSocket: options.smtpConnectSocket,
    });
  }
  if (provider === 'smtp') return null;

  const apiKey = String(options.apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  const from = String(options.from ?? process.env.OTP_EMAIL_FROM ?? '').trim();
  const templateId = String(options.templateId ?? process.env.RESEND_OTP_TEMPLATE_ID ?? '').trim();
  if (!apiKey || !from) return null;

  const apiBaseUrl = String(options.apiBaseUrl ?? 'https://api.resend.com').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxRetries = Math.max(0, Math.min(5, Math.floor(options.maxRetries ?? 2)));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 250);

  const sleep = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());
  const retryDelayMs = (attempt: number, retryAfterHeader: string | null) => {
    const parsed = retryAfterHeader ? Number(retryAfterHeader.trim()) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(5000, Math.ceil(parsed * 1000));
    }
    return baseDelayMs * (2 ** attempt);
  };

  return {
    async sendOtpEmail({ to, workspaceName, code, expiresMinutes, idempotencyKey }) {
      const idemKey = String(idempotencyKey || `otp-mail/${crypto.randomUUID()}`).trim().slice(0, 256);
      const subject = `[ChốtMẫu] Mã OTP đặt lại mật khẩu: ${code}`;
      const payload = templateId
        ? {
            from,
            to: [to],
            subject,
            template: {
              id: templateId,
              variables: {
                WORKSPACE_NAME: workspaceName,
                OTP_CODE: code,
                EXPIRES_MINUTES: expiresMinutes,
              },
            },
          }
        : {
            from,
            to: [to],
            subject,
            text: `Mã OTP đặt lại mật khẩu cho xưởng "${workspaceName}" là: ${code}\nMã có hiệu lực trong ${expiresMinutes} phút. Tuyệt đối không chia sẻ mã này cho người khác.`,
          };

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        let res: Response;
        try {
          res = await fetchImpl(`${apiBaseUrl}/emails`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000),
          });
        } catch (err) {
          if (attempt < maxRetries) {
            await sleep(retryDelayMs(attempt, null));
            continue;
          }
          throw err;
        }

        if (res.ok) {
          await res.json().catch(() => null);
          return;
        }

        const bodyText = await res.text().catch(() => '');
        const retryable =
          res.status === 429 ||
          res.status >= 500 ||
          (res.status === 409 && bodyText.includes('concurrent_idempotent_requests'));

        if (retryable && attempt < maxRetries) {
          await sleep(retryDelayMs(attempt, res.headers.get('retry-after')));
          continue;
        }

        throw new Error(`Resend HTTP ${res.status}: ${bodyText.slice(0, 160)}`);
      }
    },
  };
}

export function isEmailOtpConfigured() {
  return Boolean(liveOtpMailer());
}
