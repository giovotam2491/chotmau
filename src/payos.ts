import { randomBytes, randomUUID } from 'node:crypto';
import { PayOS, type Webhook } from '@payos/node';
import type { ChotMauStore } from './store.js';
import type { Workspace } from './store-base.js';

const days = { '1m': 30, '6m': 180, '1y': 365 } as const;
type Term = keyof typeof days;
type Order = {
  order_code: number; workspace_id: string; term: Term; amount: number; days: number;
  status: string; checkout_url: string | null; link_id: string | null;
};
export type PaymentProvider = {
  paymentRequests: Pick<PayOS['paymentRequests'], 'create' | 'get'>;
  webhooks: Pick<PayOS['webhooks'], 'verify'>;
};
function fail(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode });
}
export function livePaymentConfig() {
  if (process.env.PAYOS_LIVE_ENABLED !== '1') return null;
  const origin = new URL(process.env.PAYOS_PUBLIC_ORIGIN || '');
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('PAYOS_PUBLIC_ORIGIN cần là origin HTTPS.');
  return { provider: new PayOS({ baseURL: 'https://api-merchant.payos.vn', timeout: 8000, maxRetries: 0, logLevel: 'off' }), origin: origin.origin };
}
export function assertPaymentOwner(ws: Workspace) {
  if (ws.id === 'ws_default' || ws.current_member.role !== 'owner') fail(403, 'Chỉ chủ xưởng thực mới có thể quản lý thanh toán.');
}
export function paymentHistory(store: ChotMauStore, ws: Workspace, offset: number) {
  assertPaymentOwner(ws);
  if (!Number.isSafeInteger(offset) || offset < 0) fail(400, 'Trang không hợp lệ.');
  return store.db.prepare('SELECT order_code, term, amount, currency, status, created_at, paid_at FROM payos_orders WHERE workspace_id=? ORDER BY created_at DESC,order_code DESC LIMIT 25 OFFSET ?').all(ws.id, offset);
}
export function createPaymentService(store: ChotMauStore, provider: PaymentProvider, origin: string) {
  const db = store.db;
  const inflight = new Map<number, Promise<{ orderCode: number; checkoutUrl?: string; status: string }>>();
  const byCode = (code: number) => db.prepare<Order>('SELECT * FROM payos_orders WHERE order_code=?').get(code);
  async function checkout(ws: Workspace, body: Record<string, unknown>) {
    assertPaymentOwner(ws);
    const { term, requestKey } = body;
    if (typeof term !== 'string' || !Object.hasOwn(days, term) || typeof requestKey !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestKey)) fail(400, 'Kỳ hạn hoặc mã yêu cầu không hợp lệ.');
    const period = term as Term;
    const amount = store.getPublicBillingConfig()[`price_${period}`];
    if (!Number.isSafeInteger(amount) || amount <= 0) fail(503, 'Giá gói chưa sẵn sàng.');
    const order = store._tx(() => {
      const existing = db.prepare<Order>('SELECT * FROM payos_orders WHERE workspace_id=? AND request_key=?').get(ws.id, requestKey);
      if (existing) {
        if (existing.term !== period) fail(409, 'Mã yêu cầu thuộc kỳ hạn khác.');
        return existing;
      }
      const code = randomBytes(6).readUIntBE(0, 6) + 1;
      return db.prepare<Order>('INSERT INTO payos_orders(order_code,workspace_id,request_key,term,days,amount) VALUES(?,?,?,?,?,?) RETURNING *').get(code,ws.id,requestKey,term,days[period],amount)!;
    });
    if (order.status !== 'PENDING') return { orderCode: order.order_code, status: order.status };
    if (order.checkout_url) return { orderCode: order.order_code, checkoutUrl: order.checkout_url, status: order.status };
    const pendingTask = inflight.get(order.order_code);
    if (pendingTask) return pendingTask;

    const redirect = origin + '/?payos_order=' + order.order_code;
    const task = (async () => {
      const link = await provider.paymentRequests.create({ orderCode: order.order_code, amount: order.amount, description: 'CHOTMAU', cancelUrl: redirect, returnUrl: redirect })
        .catch(() => fail(502, 'Chưa nhận được xác nhận tạo link từ payOS.'));
      if (link.orderCode !== order.order_code || link.amount !== order.amount || link.currency !== 'VND' || !link.paymentLinkId || !/^https:\/\/pay\.payos\.vn\//.test(link.checkoutUrl)) fail(502, 'Thông tin link thanh toán chưa khớp.');
      db.prepare('UPDATE payos_orders SET checkout_url=?, link_id=? WHERE order_code=? AND (link_id IS NULL OR link_id=?)').run(link.checkoutUrl, link.paymentLinkId, order.order_code, link.paymentLinkId);
      return { orderCode: order.order_code, checkoutUrl: link.checkoutUrl, status: order.status };
    })().finally(() => {
      inflight.delete(order.order_code);
    });
    inflight.set(order.order_code, task);
    return task;
  }
  function settle(code: number, amount: number, currency: string, link: string, reference: string) {
    return store._tx(() => {
      const order = byCode(code);
      if (!order) return; // Includes payOS channel registration probes.
      if (currency !== 'VND' || amount !== order.amount || !link || (order.link_id && link !== order.link_id)) fail(409, 'Giao dịch không khớp đơn.');
      const bankReference = String(reference || '').trim().toUpperCase();
      if (!bankReference || bankReference.length > 100) fail(409, 'Thiếu mã đối soát.');
      if (order.status === 'PAID' || order.status === 'REFUNDED') return;
      if (db.prepare('SELECT 1 FROM billing_transactions WHERE bank_reference=?').get(bankReference)) fail(409, 'Mã giao dịch đã được ghi sổ.');
      const ws = db.prepare<{plan: string; plan_expires_at: string}>('SELECT plan,plan_expires_at FROM workspaces WHERE id=?').get(order.workspace_id);
      if (!ws) fail(409, 'Xưởng không còn tồn tại.');
      const previous = ws.plan === 'pro' ? Date.parse(ws.plan_expires_at) : 0;
      const now = Date.now();
      const nowText = new Date(now).toISOString();
      const expires = new Date(Math.max(now, previous || 0) + order.days * 86400000).toISOString();
      if (ws.plan !== 'pro' || ws.plan_expires_at) db.prepare("UPDATE workspaces SET plan='pro', plan_expires_at=? WHERE id=?").run(expires, order.workspace_id);
      db.prepare("UPDATE upgrade_requests SET status='approved', updated_at=? WHERE workspace_id=? AND status='pending'").run(nowText, order.workspace_id);
      db.prepare("INSERT INTO billing_transactions(id,workspace_id,term,amount,days,transfer_code,note,actor,created_at,bank_reference) VALUES(?,?,?,?,?,?,'','payOS',?,?)")
        .run(randomUUID(),order.workspace_id,order.term,order.amount,order.days,String(code),nowText,bankReference);
      db.prepare("UPDATE payos_orders SET status='PAID', link_id=?, paid_at=now() WHERE order_code=?").run(link,code);
    });
  }
  async function webhook(body: Record<string, unknown>) {
    const data = await provider.webhooks.verify(body as unknown as Webhook).catch(() => fail(401, 'Chữ ký payOS không hợp lệ.'));
    if (body.success === true && body.code === '00' && data.code === '00') settle(data.orderCode,data.amount,data.currency,data.paymentLinkId,data.reference);
  }
  async function reconcile(ws: Workspace, code: unknown) {
    assertPaymentOwner(ws);
    if (typeof code !== 'number' || !Number.isSafeInteger(code) || code <= 0) fail(400, 'Mã đơn không hợp lệ.');
    const order = byCode(code);
    if (!order || order.workspace_id !== ws.id) fail(404, 'Không tìm thấy đơn.');
    if (order.status === 'PAID' || order.status === 'REFUNDED') return { status: order.status };
    const detail = await provider.paymentRequests.get(code).catch(() => fail(502, 'Chưa lấy được trạng thái từ payOS.'));
    if (detail.orderCode !== code || detail.amount !== order.amount || !order.link_id || detail.id !== order.link_id) fail(409, 'Cần đối soát thủ công mã link thanh toán.');
    if (detail.status === 'PAID') {
      if (detail.amountRemaining !== 0 || detail.amountPaid !== order.amount || detail.transactions.length !== 1 || detail.transactions[0].amount !== order.amount) fail(409, 'Cần đối soát số tiền trên sao kê.');
      settle(code,order.amount,'VND',detail.id,detail.transactions[0].reference);
    } else if (['CANCELLED','EXPIRED','FAILED'].includes(detail.status)) {
      db.prepare("UPDATE payos_orders SET status=? WHERE order_code=? AND status='PENDING'").run(detail.status,code);
    }
    return { status: byCode(code)!.status };
  }
  return { checkout, webhook, reconcile };
}
