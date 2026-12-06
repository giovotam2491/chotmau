export function turnstileConfig() {
  const sitekey = process.env.TURNSTILE_SITE_KEY || '';
  const secret = process.env.TURNSTILE_SECRET || '';
  const hostname = process.env.TURNSTILE_HOSTNAME || '';
  if ((sitekey || secret || hostname) && !(sitekey && secret && hostname)) {
    throw Object.assign(new Error('Cấu hình xác minh người dùng chưa đầy đủ.'), { statusCode: 503 });
  }
  return { sitekey, secret, hostname };
}

export async function checkChallenge(body: Record<string, unknown>, action: string) {
  const { secret, hostname } = turnstileConfig();
  if (!secret) return;
  const token = body['cf-turnstile-response'];
  if (typeof token === 'string' && token.length > 0 && token.length <= 2048) {
    let result;
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', body: new URLSearchParams({ secret, response: token }), signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error();
      result = await response.json();
    } catch {
      throw Object.assign(new Error('Dịch vụ xác minh tạm gián đoạn. Vui lòng thử lại.'), { statusCode: 503 });
    }
    if (result?.success === true && result.action === action && result.hostname === hostname) return;
  }
  throw Object.assign(new Error('Vui lòng hoàn tất xác minh rồi thử lại.'), { statusCode: 403 });
}
