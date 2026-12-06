import { execFileSync } from 'node:child_process';
import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ResponseFields } from './response-fields.js';
import { openPostgres } from '../src/postgres/database.js';
import { createApp } from '../src/server.js';
import type { PaymentProvider } from '../src/payos.js';
import { runBackupSnapshot, restoreBackupSnapshot } from '../src/backup.js';
import { createSentryReporter } from '../src/sentry.js';

async function enrollTestOwner(baseUrl: string, key: string) {
  const post = <K extends keyof ResponseFields = never>(route: string, body: object) => reqJson<K>(baseUrl, '/api/admin/' + route, { method: 'POST', body: JSON.stringify(body) });
  const setup = await post<'secret' | 'token'>('setup', { key });
  assert.equal(setup.status, 200);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...setup.data.secret].map(c => alphabet.indexOf(c).toString(2).padStart(5,'0')).join('');
  const bytes = bits.match(/.{8}/g);
  assert.ok(bytes);
  const secret = Buffer.from(bytes.map(byte => parseInt(byte,2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest = crypto.createHmac('sha1',secret).update(counter).digest();
  const code = String((digest.readUInt32BE(digest[19]&15) & 0x7fffffff) % 1000000).padStart(6,'0');
  const credentials = { username: 'test.owner', password: 'test-only-owner-password' };
  const enrolled = await post<'recovery'>('enroll', { ...credentials, token: setup.data.token, code });
  assert.equal(enrolled.status, 200);
  assert.equal((await post('setup', { key })).status, 403);
  assert.equal((await post('login', { key })).status, 403);
  assert.equal((await post('login', { ...credentials, code })).status, 403);
  const recovery = { ...credentials, code: enrolled.data.recovery[0] };
  const other = await post('login', recovery);
  assert.equal(other.status, 200);
  assert.equal((await post('login', recovery)).status, 403);
  const cookie = enrolled.setCookie.split(';')[0];
  const sessions = await reqJson<'current' | 'sessions'>(baseUrl, '/api/admin/sessions', {}, cookie);
  const second = sessions.data.sessions.find(s => s.id !== sessions.data.current);
  assert.ok(second);
  await reqJson(baseUrl, '/api/admin/sessions', { method: 'DELETE', body: JSON.stringify({ id: second.id }) }, cookie);
  assert.equal((await reqJson(baseUrl, '/api/admin/dashboard', {}, other.setCookie.split(';')[0])).status, 401);
  return enrolled;
}

async function startTestServer(options: Parameters<typeof createApp>[0] = {}) {
  if (process.env.DATABASE_URL) throw new Error('Use local PGHOST/PGUSER for isolated tests');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chotmau-test-'));
  const postgresDbs: string[] = [];
  const previous = { PGDATABASE: process.env.PGDATABASE, PGRESTORE_DATABASE: process.env.PGRESTORE_DATABASE, BACKUP_DIR: process.env.BACKUP_DIR };
  function removeTestData() {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    for (const name of postgresDbs) execFileSync('dropdb', ['-w', name]);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  let server: ReturnType<typeof createApp>['server'];
  let db: ReturnType<typeof createApp>['db'] | undefined;
  let adminKey: string;
  let uploadsDir: string;
  try {
    process.env.BACKUP_DIR = path.join(tempDir, 'backups');
    for (const key of ['PGDATABASE', 'PGRESTORE_DATABASE']) {
      const name = 'cm_test_' + crypto.randomBytes(10).toString('hex');
      execFileSync('createdb', ['-w', name]);
      postgresDbs.push(name);
      process.env[key] = name;
    }
    ({ server, db, adminKey, uploadsDir } = createApp({ dataDir: tempDir, adminKey: 'test-admin-secret-key', ...options }));
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  } catch (error) {
    db?.close();
    removeTestData();
    throw error;
  }
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  const database = db;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    db,
    uploadsDir,
    dataDir: tempDir,
    adminKey,
    cleanup: async () => {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      database.close();
      removeTestData();
    },
  };
}

async function reqJson<K extends keyof ResponseFields = never>(baseUrl: string, pathname: string, options: RequestInit = {}, cookie = '') {
  const res = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body && typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.headers || {}),
    },
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const data = await res.json() as Pick<ResponseFields, K>;
  return { status: res.status, data, setCookie };
}

test('ChốtMẫu Multi-tenant Auth, Security Isolation, Plan Limit & End-to-End Proofing', async () => {
  const { baseUrl, db, adminKey, cleanup } = await startTestServer();
  try {
    // 1. Health & unauthenticated guard
    const health = await reqJson<'ok'>(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const unauthProjects = await reqJson(baseUrl, '/api/projects');
    assert.equal(unauthProjects.status, 401);

    // 2. Demo login works and shows 2 seeded projects
    const demoLogin = await reqJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    assert.equal(demoLogin.status, 200);
    assert.ok(demoLogin.setCookie.includes('chotmau_sid='));
    const demoCookie = demoLogin.setCookie.split(';')[0];

    const demoList = await reqJson<'projects'>(baseUrl, '/api/projects', {}, demoCookie);
    assert.equal(demoList.status, 200);
    assert.equal(demoList.data.projects.length, 2);
    const demoProjectId = demoList.data.projects[0].id;

    // 3. Register a brand new independent Studio B
    const regB = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng In Sao Việt',
        phone: '0987654321',
        email: 'saoviet@example.com',
        password: 'secret123',
      }),
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.setCookie.split(';')[0];

    // Studio B sees 0 projects & CANNOT access Studio Demo's project
    const listB = await reqJson<'projects'>(baseUrl, '/api/projects', {}, cookieB);
    assert.equal(listB.data.projects.length, 0);

    const crossAccess = await reqJson(baseUrl, `/api/projects/${demoProjectId}`, {}, cookieB);
    assert.equal(crossAccess.status, 404);

    // 4. Studio B uploads SVG & creates project #1
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>';
    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieB },
      body: svg,
    });
    assert.equal(uploadRes.status, 201);
    const { imagePath } = await uploadRes.json();

    const created = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Hộp bánh trung thu 4 cái',
          clientName: 'Tiệm Bánh An Nhiên',
          clientPhone: '0901222333',
          category: 'In ấn',
          imagePath,
          note: 'Giấy Ivory 350gsm cán mờ',
        }),
      },
      cookieB
    );
    assert.equal(created.status, 201);
    const project = created.data.project;
    const v1 = project.versions[0];
    const token = project.share_token;

    // 5. Public client adds pin comment via share endpoint (no login needed!)
    const pinRes = await reqJson<'annotation'>(baseUrl, `/api/share/${token}/annotations`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: v1.id,
        xPercent: 42.5,
        yPercent: 60.2,
        authorName: 'Chị An',
        content: 'Đổi chữ thành màu vàng kim giúp chị',
      }),
    });
    assert.equal(pinRes.status, 201);
    assert.equal(pinRes.data.annotation.pin_number, 1);

    const afterPin = await reqJson<'project'>(baseUrl, `/api/share/${token}`);
    assert.equal(afterPin.data.project.status, 'changes_requested');

    // Studio A (Demo) CANNOT toggle Studio B's annotation
    const crossPatch = await reqJson(
      baseUrl,
      `/api/annotations/${pinRes.data.annotation.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) },
      demoCookie
    );
    assert.equal(crossPatch.status, 404);

    // Studio B resolves pin & uploads V2 -> V1 locks
    const resolveRes = await reqJson(
      baseUrl,
      `/api/annotations/${pinRes.data.annotation.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) },
      cookieB
    );
    assert.equal(resolveRes.status, 200);

    const v2Res = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${project.id}/versions`,
      { method: 'POST', body: JSON.stringify({ imagePath, note: 'Đã sửa màu vàng kim' }) },
      cookieB
    );
    assert.equal(v2Res.status, 201);
    assert.equal(v2Res.data.project.versions[0].is_locked, true);
    assert.equal(v2Res.data.project.versions[1].is_locked, false);

    // 6. Client approves latest V2 with signature
    const v2 = v2Res.data.project.versions[1];
    const approveRes = await reqJson<'project'>(baseUrl, `/api/share/${token}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: v2.id,
        approverName: 'Nguyễn Thị An',
        approverPhone: '0901222333',
        note: 'Ok in 1.000 hộp nhé',
        signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      }),
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.project.status, 'approved');
    assert.match(approveRes.data.project.approval.verification_code, /^CM-[A-F0-9]{6}$/);

    // 7. Free plan limit: Studio B creates #2..#5, then #6 is blocked with 402
    for (const num of [2, 3, 4, 5]) {
      const r = await reqJson(
        baseUrl,
        '/api/projects',
        {
          method: 'POST',
          body: JSON.stringify({ title: `Đơn ${num}`, clientName: 'Khách', imagePath }),
        },
        cookieB
      );
      assert.equal(r.status, 201);
    }

    const blocked6 = await reqJson<'code'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Đơn 6', clientName: 'Khách', imagePath }),
      },
      cookieB
    );
    assert.equal(blocked6.status, 402);
    assert.equal(blocked6.data.code, 'PLAN_LIMIT_REACHED');

    // 8. Studio B requests Pro upgrade
    const upgRes = await reqJson<'workspace'>(
      baseUrl,
      '/api/billing/request-upgrade',
      {
        method: 'POST',
        body: JSON.stringify({ contactPhone: '0987654321', note: 'Nâng cấp gói 1 tháng' }),
      },
      cookieB
    );
    assert.equal(upgRes.status, 200);
    assert.ok(upgRes.data.workspace.pending_upgrade);

    // 9. Public static pages OK; direct /uploads/ must be closed (404)
    for (const p of ['/', '/p/demo-tra-sua-may', '/css/tokens.css', '/css/base.css', '/dist/index.js', '/dist/review.js']) {
      const pageRes = await fetch(`${baseUrl}${p}`);
      assert.equal(pageRes.status, 200, `Expected 200 for ${p}`);
    }
    const directUploadRes = await fetch(`${baseUrl}/uploads/demo-banghieu-v2.svg`);
    assert.equal(directUploadRes.status, 404);

    // Protected media endpoint works with valid studio session or share token, includes CSP sandbox
    const studioMediaOk = await fetch(`${baseUrl}${created.data.project.versions[0].image_path}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(studioMediaOk.status, 200);
    assert.ok(studioMediaOk.headers.get('content-security-policy')?.includes('sandbox'));
    assert.equal(studioMediaOk.headers.get('x-content-type-options'), 'nosniff');

    const studioMediaCross = await fetch(`${baseUrl}${created.data.project.versions[0].image_path}`, {
      headers: { Cookie: demoCookie },
    });
    assert.equal(studioMediaCross.status, 404);

    // 10. Audit security checks: SVG XSS rejected, bad PNG magic rejected, external imagePath rejected, 0% coords preserved
    const xssSvg = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieB },
      body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    });
    assert.equal(xssSvg.status, 400);

    const fakePng = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', Cookie: cookieB },
      body: 'not-a-real-png',
    });
    assert.equal(fakePng.status, 400);

    const extImg = await reqJson(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Test', clientName: 'Khách', imagePath: 'https://evil.example/x.png' }),
      },
      demoCookie
    );
    assert.equal(extImg.status, 400);

    // 11. VietQR deposit flow + 0% pin coordinate + non-PNG signature rejection
    const wsUpdate = await reqJson<'workspace'>(
      baseUrl,
      '/api/workspace',
      {
        method: 'PUT',
        body: JSON.stringify({
          bank_bin: '970422',
          bank_account: '0909888777',
          bank_owner: 'XUONG TEST',
        }),
      },
      demoCookie
    );
    assert.equal(wsUpdate.status, 200);
    assert.equal(wsUpdate.data.workspace.bank_bin, '970422');

    const crossUploadAttempt = await reqJson<'code'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Dùng trộm ảnh xưởng khác',
          clientName: 'Anh Hải',
          imagePath,
        }),
      },
      demoCookie
    );
    assert.equal(crossUploadAttempt.status, 403);
    assert.equal(crossUploadAttempt.data.code, 'FORBIDDEN');

    const demoUp = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: demoCookie },
      body: svg,
    });
    assert.equal(demoUp.status, 201);
    const { imagePath: demoImagePath } = await demoUp.json() as { imagePath: string };

    const depPrjRes = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Đơn có cọc',
          clientName: 'Anh Hải',
          depositAmount: 500000,
          imagePath: demoImagePath,
        }),
      },
      demoCookie
    );
    assert.equal(depPrjRes.status, 201);
    const depPrj = depPrjRes.data.project;
    assert.equal(depPrj.deposit_amount, 500000);
    assert.equal(depPrj.deposit_status, 'pending');

    const zeroPin = await reqJson<'annotation'>(baseUrl, `/api/share/${depPrj.share_token}/annotations`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: depPrj.versions[0].id,
        xPercent: 0,
        yPercent: 0,
        authorName: 'Anh Hải',
        content: 'Ghim sát mép góc trên trái',
      }),
    });
    assert.equal(zeroPin.status, 201);
    assert.equal(zeroPin.data.annotation.x_percent, 0);
    assert.equal(zeroPin.data.annotation.y_percent, 0);

    const aprNoSig = await reqJson(baseUrl, `/api/share/${depPrj.share_token}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approverName: 'Anh Hải', signatureData: '' }),
    });
    assert.equal(aprNoSig.status, 400);

    const aprSvgSig = await reqJson(baseUrl, `/api/share/${depPrj.share_token}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        approverName: 'Anh Hải',
        signatureData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      }),
    });
    assert.equal(aprSvgSig.status, 400);

    const validPngSig =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const aprValidSig = await reqJson<'project'>(baseUrl, `/api/share/${depPrj.share_token}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        approverName: 'Anh Hải',
        signatureData: validPngSig,
      }),
    });
    assert.equal(aprValidSig.status, 200);
    assert.equal(aprValidSig.data.project.approval.signature_data, validPngSig);

    const repDep = await reqJson<'project'>(baseUrl, `/api/share/${depPrj.share_token}/report-deposit`, {
      method: 'POST',
      body: JSON.stringify({ note: 'Đã CK MB' }),
    });
    assert.equal(repDep.status, 200);
    assert.equal(repDep.data.project.deposit_status, 'reported_paid');

    const confDep = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${depPrj.id}/confirm-deposit`,
      { method: 'POST' },
      demoCookie
    );
    assert.equal(confDep.status, 200);
    assert.equal(confDep.data.project.deposit_status, 'confirmed');

    // 12. PIN-locked share link, edit specs, duplicate, rotate token, cancel, change-password & delete account
    const studioCReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng C',
        email: 'xuongc@example.com',
        password: 'password123',
      }),
    });
    assert.equal(studioCReg.status, 201);
    const cookieC = studioCReg.setCookie.split(';')[0];

    const upC = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieC },
      body: svg,
    });
    const { imagePath: imgC } = await upC.json();

    const pinPrjRes = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Catalogue Cty X',
          clientName: 'Anh Long',
          specSize: 'A4 (21x29.7cm)',
          specMaterial: 'Couche 150gsm',
          specQuantity: '500 cuốn',
          totalAmount: 4500000,
          accessPin: '2468',
          imagePath: imgC,
        }),
      },
      cookieC
    );
    assert.equal(pinPrjRes.status, 201);
    const pinPrj = pinPrjRes.data.project;
    assert.equal(pinPrj.has_pin, true);
    assert.equal(pinPrj.spec_size, 'A4 (21x29.7cm)');

    // Share link is locked until PIN unlocked
    const lockedGet = await reqJson<'project'>(baseUrl, `/api/share/${pinPrj.share_token}`);
    assert.equal(lockedGet.status, 200);
    assert.equal(lockedGet.data.project.lockedByPin, true);
    assert.equal(lockedGet.data.project.versions, undefined);

    const badPin = await reqJson(baseUrl, `/api/share/${pinPrj.share_token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ pin: '0000' }),
    });
    assert.equal(badPin.status, 403);

    const goodPin = await reqJson(baseUrl, `/api/share/${pinPrj.share_token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ pin: '2468' }),
    });
    assert.equal(goodPin.status, 200);
    const pinCookie = goodPin.setCookie.split(';')[0];

    const unlockedGet = await reqJson<'project'>(baseUrl, `/api/share/${pinPrj.share_token}`, {}, pinCookie);
    assert.equal(unlockedGet.data.project.lockedByPin, false);
    assert.equal(unlockedGet.data.project.versions.length, 1);

    const shareMediaOk = await fetch(`${baseUrl}${unlockedGet.data.project.versions[0].image_path}`, {
      headers: { Cookie: pinCookie },
    });
    assert.equal(shareMediaOk.status, 200);

    // Edit project specs
    const edited = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${pinPrj.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({ specQuantity: '1.000 cuốn', totalAmount: 8200000 }),
      },
      cookieC
    );
    assert.equal(edited.status, 200);
    assert.equal(edited.data.project.spec_quantity, '1.000 cuốn');

    // Rotate share token invalidates old link
    const rotated = await reqJson<'project'>(baseUrl, `/api/projects/${pinPrj.id}/rotate-token`, { method: 'POST' }, cookieC);
    assert.equal(rotated.status, 200);
    assert.notEqual(rotated.data.project.share_token, pinPrj.share_token);
    const oldTokenRes = await reqJson(baseUrl, `/api/share/${pinPrj.share_token}`);
    assert.equal(oldTokenRes.status, 404);

    // Duplicate & cancel
    const dupRes = await reqJson<'project'>(baseUrl, `/api/projects/${pinPrj.id}/duplicate`, { method: 'POST' }, cookieC);
    assert.equal(dupRes.status, 201);
    const cancelRes = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${dupRes.data.project.id}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason: 'Khách đổi lịch' }) },
      cookieC
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.project.status, 'cancelled');

    // Change password invalidates old session & delete account cleans up
    const cpRes = await reqJson(
      baseUrl,
      '/api/auth/change-password',
      { method: 'POST', body: JSON.stringify({ currentPassword: 'password123', newPassword: 'newpass456' }) },
      cookieC
    );
    assert.equal(cpRes.status, 200);
    const newCookieC = cpRes.setCookie.split(';')[0];

    const oldSessFail = await reqJson(baseUrl, '/api/projects', {}, cookieC);
    assert.equal(oldSessFail.status, 401);

    // 13. Sprint 5: Multi-page proofing, specFinishing/installAddress, HEAD media, Staff RBAC, Demo reset & local pdf.js
    const studioDReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng D Đa Trang',
        email: 'xuongd@example.com',
        password: 'password123',
      }),
    });
    assert.equal(studioDReg.status, 201);
    const ownerDCookie = studioDReg.setCookie.split(';')[0];

    const upD1 = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: ownerDCookie },
      body: svg,
    });
    const { imagePath: imgD1 } = await upD1.json();

    const upD2 = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: ownerDCookie },
      body: svg,
    });
    const { imagePath: imgD2 } = await upD2.json();

    const multiPrjRes = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Menu 2 mặt Quán Phở',
          clientName: 'Cô Ba',
          specSize: 'A4 (21x29.7cm)',
          specMaterial: 'C300 cán mờ',
          specFinishing: 'Ép plastic 2 mặt, bo góc',
          specQuantity: '100 tờ',
          installAddress: '45 Hai Bà Trưng, Q1',
          pages: [
            { imagePath: imgD1, label: 'Mặt trước' },
            { imagePath: imgD2, label: 'Mặt sau' },
          ],
        }),
      },
      ownerDCookie
    );
    assert.equal(multiPrjRes.status, 201);
    const multiPrj = multiPrjRes.data.project;
    assert.equal(multiPrj.spec_finishing, 'Ép plastic 2 mặt, bo góc');
    assert.equal(multiPrj.install_address, '45 Hai Bà Trưng, Q1');
    assert.equal(multiPrj.versions[0].pages.length, 2);
    const page2Id = multiPrj.versions[0].pages[1].id;

    // HEAD /api/media/share/... returns 200
    const shareMulti = await reqJson<'project'>(baseUrl, `/api/share/${multiPrj.share_token}`);
    assert.equal(shareMulti.status, 200);
    const headMedia = await fetch(`${baseUrl}${shareMulti.data.project.versions[0].pages[1].image_path}`, {
      method: 'HEAD',
    });
    assert.equal(headMedia.status, 200);

    // Pin on page 2
    const page2Pin = await reqJson<'annotation'>(baseUrl, `/api/share/${multiPrj.share_token}/annotations`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: multiPrj.versions[0].id,
        pageId: page2Id,
        xPercent: 40,
        yPercent: 60,
        authorName: 'Cô Ba',
        content: 'Tăng giá Phở Đặc Biệt lên 65k',
      }),
    });
    assert.equal(page2Pin.status, 201);
    assert.equal(page2Pin.data.annotation.page_id, page2Id);

    // Owner creates staff account
    const createStaff = await reqJson<'member'>(
      baseUrl,
      '/api/members',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Nhân viên Tuấn',
          email: 'tuan.staff@example.com',
          password: 'staffpass123',
        }),
      },
      ownerDCookie
    );
    assert.equal(createStaff.status, 201);
    assert.equal(createStaff.data.member.role, 'staff');

    // Staff logs in
    const staffLogin = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'tuan.staff@example.com', password: 'staffpass123' }),
    });
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.data.workspace.current_member.role, 'staff');
    const staffCookie = staffLogin.setCookie.split(';')[0];

    // Staff allowed: add annotation with own name in author
    const staffNote = await reqJson(
      baseUrl,
      `/api/versions/${multiPrj.versions[0].id}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify({
          pageId: page2Id,
          xPercent: 50,
          yPercent: 50,
          content: 'Đã kiểm tra file in mặt sau',
        }),
      },
      staffCookie
    );
    assert.equal(staffNote.status, 201);

    // Staff forbidden (403) on owner-only routes
    const staffPutWs = await reqJson(
      baseUrl,
      '/api/workspace',
      { method: 'PUT', body: JSON.stringify({ bankAccount: '999999' }) },
      staffCookie
    );
    assert.equal(staffPutWs.status, 403);

    const staffMembers = await reqJson(baseUrl, '/api/members', {}, staffCookie);
    assert.equal(staffMembers.status, 403);

    const staffDeletePrj = await reqJson(baseUrl, `/api/projects/${multiPrj.id}`, { method: 'DELETE' }, staffCookie);
    assert.equal(staffDeletePrj.status, 403);

    const staffUpgrade = await reqJson(
      baseUrl,
      '/api/billing/request-upgrade',
      { method: 'POST', body: JSON.stringify({ planRequested: 'pro' }) },
      staffCookie
    );
    assert.equal(staffUpgrade.status, 403);

    const staffDelAcc = await reqJson(
      baseUrl,
      '/api/auth/account',
      { method: 'DELETE', body: JSON.stringify({ password: 'staffpass123' }) },
      staffCookie
    );
    assert.equal(staffDelAcc.status, 403);

    // Staff changes own password: owner session still works, old staff session rejected
    const staffCp = await reqJson(
      baseUrl,
      '/api/auth/change-password',
      { method: 'POST', body: JSON.stringify({ currentPassword: 'staffpass123', newPassword: 'staffnew999' }) },
      staffCookie
    );
    assert.equal(staffCp.status, 200);
    const oldStaffRetry = await reqJson(baseUrl, '/api/projects', {}, staffCookie);
    assert.equal(oldStaffRetry.status, 401);
    const ownerStillOk = await reqJson(baseUrl, '/api/projects', {}, ownerDCookie);
    assert.equal(ownerStillOk.status, 200);

    // Demo workspace quota exemption + reset endpoint
    const demoReset = await reqJson(baseUrl, '/api/auth/demo/reset', { method: 'POST' }, demoCookie);
    assert.equal(demoReset.status, 200);
    const demoListAfterReset = await reqJson<'projects'>(baseUrl, '/api/projects', {}, demoCookie);
    assert.equal(demoListAfterReset.status, 200);
    const demo1 = demoListAfterReset.data.projects.find((p) => p.id === 'prj_demo1');
    assert.ok(demo1);
    assert.equal(demo1.status, 'pending_review');

    // 14. Sprint 6: Real PNG signature validation, SVG/PNG upload hardening, PIN rotation cookie invalidation,
    // strict financial RBAC, deposit gating, replies, hidePrice, internalNote & delete cleanup
    const slashXssSvg = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: ownerDCookie },
      body: '<svg xmlns="http://www.w3.org/2000/svg"><g/onload=alert(1)></g></svg>',
    });
    assert.equal(slashXssSvg.status, 400);

    const shortPng = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', Cookie: ownerDCookie },
      body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    assert.equal(shortPng.status, 400);

    const fakeSigPrj = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Đơn Bảo Mật S6',
          clientName: 'Anh Vũ',
          totalAmount: 3000000,
          depositAmount: 1000000,
          hidePrice: true,
          internalNote: 'Xuất kẽm 4 màu CMYK',
          accessPin: '1357',
          imagePath: imgD1,
        }),
      },
      ownerDCookie
    );
    assert.equal(fakeSigPrj.status, 201);
    const s6Prj = fakeSigPrj.data.project;
    assert.equal(s6Prj.internal_note, 'Xuất kẽm 4 màu CMYK');
    assert.equal(s6Prj.hide_price, true);

    // Unlock with PIN 1357
    const unlock1 = await reqJson(baseUrl, `/api/share/${s6Prj.share_token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ pin: '1357' }),
    });
    assert.equal(unlock1.status, 200);
    const pinCookie1 = unlock1.setCookie.split(';')[0];

    const shareUnlocked = await reqJson<'project'>(baseUrl, `/api/share/${s6Prj.share_token}`, {}, pinCookie1);
    assert.equal(shareUnlocked.data.project.lockedByPin, false);
    // hidePrice & internalNote masked for client
    assert.equal(shareUnlocked.data.project.total_amount, 0);
    assert.equal(shareUnlocked.data.project.internal_note, '');

    // Changing PIN invalidates pinCookie1 immediately
    const changePinRes = await reqJson(
      baseUrl,
      `/api/projects/${s6Prj.id}`,
      { method: 'PUT', body: JSON.stringify({ accessPin: '2468' }) },
      ownerDCookie
    );
    assert.equal(changePinRes.status, 200);
    const stalePinAccess = await reqJson<'project'>(baseUrl, `/api/share/${s6Prj.share_token}`, {}, pinCookie1);
    assert.equal(stalePinAccess.data.project.lockedByPin, true);

    const unlock2 = await reqJson(baseUrl, `/api/share/${s6Prj.share_token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ pin: '2468' }),
    });
    const pinCookie2 = unlock2.setCookie.split(';')[0];

    // Confirm deposit blocked before client approves
    const prematureDeposit = await reqJson(
      baseUrl,
      `/api/projects/${s6Prj.id}/confirm-deposit`,
      { method: 'POST' },
      ownerDCookie
    );
    assert.equal(prematureDeposit.status, 400);

    // Fake base64 PNG signature ("AAAA...") rejected 400
    const garbageSig = await reqJson(
      baseUrl,
      `/api/share/${s6Prj.share_token}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({
          approverName: 'Anh Vũ',
          signatureData: `data:image/png;base64,${'A'.repeat(120)}`,
        }),
      },
      pinCookie2
    );
    assert.equal(garbageSig.status, 400);

    // Client approves with real PNG signature -> approval snapshots price & deposit
    const okApprove = await reqJson<'project'>(
      baseUrl,
      `/api/share/${s6Prj.share_token}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({
          approverName: 'Anh Vũ',
          signatureData: validPngSig,
        }),
      },
      pinCookie2
    );
    assert.equal(okApprove.status, 200);
    // Masked in share response when hidePrice=true
    assert.equal(okApprove.data.project.approval.total_amount, 0);
    // Visible in studio response
    const studioAfterAppr = await reqJson<'project'>(baseUrl, `/api/projects/${s6Prj.id}`, {}, ownerDCookie);
    assert.equal(studioAfterAppr.data.project.approval.total_amount, 3000000);
    assert.equal(studioAfterAppr.data.project.approval.deposit_amount, 1000000);

    // Staff cannot confirm-deposit or cancel; owner can confirm & unconfirm deposit
    const staffNewCookie = staffCp.setCookie.split(';')[0];
    const staffConfirmDep = await reqJson(
      baseUrl,
      `/api/projects/${s6Prj.id}/confirm-deposit`,
      { method: 'POST' },
      staffNewCookie
    );
    assert.equal(staffConfirmDep.status, 403);

    const ownerConfirmDep = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${s6Prj.id}/confirm-deposit`,
      { method: 'POST' },
      ownerDCookie
    );
    assert.equal(ownerConfirmDep.status, 200);
    assert.equal(ownerConfirmDep.data.project.deposit_status, 'confirmed');

    const ownerUnconfirmDep = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${s6Prj.id}/unconfirm-deposit`,
      { method: 'POST' },
      ownerDCookie
    );
    assert.equal(ownerUnconfirmDep.status, 200);
    assert.equal(ownerUnconfirmDep.data.project.deposit_status, 'pending');

    // Studio reply directly on annotation & visible in share view
    const replyRes = await reqJson(
      baseUrl,
      `/api/annotations/${page2Pin.data.annotation.id}/replies`,
      { method: 'POST', body: JSON.stringify({ content: 'Dạ xưởng đã sửa thành 65k rồi ạ' }) },
      staffNewCookie
    );
    assert.equal(replyRes.status, 201);
    const shareWithReply = await reqJson<'project'>(baseUrl, `/api/share/${multiPrj.share_token}`);
    assert.equal(shareWithReply.data.project.versions[0].annotations[0].replies.length, 1);

    // createMember forces staff role (cannot create secondary owner)
    const noOwnerEsc = await reqJson<'member'>(
      baseUrl,
      '/api/members',
      {
        method: 'POST',
        body: JSON.stringify({ name: 'Thử Leo Quyền', email: 'hack@example.com', password: 'password123', role: 'owner' }),
      },
      ownerDCookie
    );
    assert.equal(noOwnerEsc.status, 201);
    assert.equal(noOwnerEsc.data.member.role, 'staff');

    const delStaffRes = await reqJson(
      baseUrl,
      `/api/members/${noOwnerEsc.data.member.id}`,
      { method: 'DELETE' },
      ownerDCookie
    );
    assert.equal(delStaffRes.status, 200);

    // Staff cannot modify prices in updateProject or cancelProject
    const staffPriceEdit = await reqJson(
      baseUrl,
      `/api/projects/${multiPrj.id}`,
      { method: 'PUT', body: JSON.stringify({ totalAmount: 9999999 }) },
      staffNewCookie
    );
    assert.equal(staffPriceEdit.status, 403);
    const staffCancel = await reqJson(
      baseUrl,
      `/api/projects/${multiPrj.id}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason: 'Phá' }) },
      staffNewCookie
    );
    assert.equal(staffCancel.status, 403);

    // 15. Company Super Admin portal (/admin), billing settings, Pro activation & expiration enforcement
    const adminHtmlRes = await fetch(`${baseUrl}/admin`);
    assert.equal(adminHtmlRes.status, 200);

    const admDenied = await reqJson(baseUrl, '/api/admin/dashboard');
    assert.equal(admDenied.status, 401);

    const admBadLogin = await reqJson(baseUrl, '/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ key: 'wrong-key' }),
    });
    assert.equal(admBadLogin.status, 403);

    const admOkLogin = await enrollTestOwner(baseUrl, adminKey);
    assert.equal(admOkLogin.status, 200);
    const adminCookie = admOkLogin.setCookie.split(';')[0];

    // Configure company Pro bank account via Admin & verify public /api/billing/info reflects it
    const saveCfg = await reqJson(
      baseUrl,
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          billing_bank_bin: '970436',
          billing_bank_account: '1020304050',
          billing_bank_owner: 'CONG TY CHOTMAU',
          support_phone: '0911222333',
          price_1m: 99000,
          price_6m: 499000,
          price_1y: 890000,
        }),
      },
      adminCookie
    );
    assert.equal(saveCfg.status, 200);

    const pubBilling = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(pubBilling.status, 200);
    assert.equal(pubBilling.data.billing.billing_bank_account, '1020304050');
    assert.equal(pubBilling.data.billing.price_1m, 99000);

    // Admin activates Pro (+30 days) for Studio B (which had hit the 5-order Free limit)
    const dashBefore = await reqJson<'upgradeRequests'>(baseUrl, '/api/admin/dashboard', {}, adminCookie);
    assert.equal(dashBefore.status, 200);
    assert.ok(dashBefore.data.upgradeRequests.some((r) => r.status === 'pending'));

    const studioBId = created.data.project.workspace_id;
    const actPro = await reqJson<'workspace'>(
      baseUrl,
      `/api/admin/workspaces/${studioBId}/subscription`,
      { method: 'POST', body: JSON.stringify({ action: 'activate_pro', days: 30, bankReference: 'TEST-FIRST-30' }) },
      adminCookie
    );
    assert.equal(actPro.status, 200);
    assert.equal(actPro.data.workspace.plan, 'pro');
    assert.ok(actPro.data.workspace.days_remaining >= 29);

    // Now Studio B can create order #6 past Free limit!
    const okOrder6 = await reqJson(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Đơn Pro 6', clientName: 'Khách Pro', imagePath }),
      },
      cookieB
    );
    assert.equal(okOrder6.status, 201);

    // Simulate expired Pro plan -> falls back to Free limit, blocking order #7 while preserving existing orders
    db.prepare('UPDATE workspaces SET plan_expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', studioBId);
    const expiredBlocked = await reqJson(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Đơn 7 Hết Hạn', clientName: 'Khách', imagePath }),
      },
      cookieB
    );
    assert.equal(expiredBlocked.status, 402);

    db.prepare('UPDATE workspaces SET plan_expires_at = ? WHERE id = ?').run('invalid-expiry', studioBId);
    const invalidExpiry = await reqJson(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Kiểm tra hạn gói', clientName: 'Khách', imagePath }),
    }, cookieB);
    assert.equal(invalidExpiry.status, 402);

    // 16. Ops & Finance upgrade: staff price masking, accountant role, completed status, billing ledger, backup & suspension
    const staffList = await reqJson<'projects'>(baseUrl, '/api/projects', {}, staffNewCookie);
    assert.equal(staffList.status, 200);
    const staffSawS6 = staffList.data.projects.find((p) => p.id === s6Prj.id);
    assert.ok(staffSawS6);
    assert.equal(staffSawS6.total_amount, 0);
    assert.equal(staffSawS6.deposit_amount, 0);

    const staffDetail = await reqJson<'project'>(baseUrl, `/api/projects/${s6Prj.id}`, {}, staffNewCookie);
    assert.equal(staffDetail.status, 200);
    assert.equal(staffDetail.data.project.total_amount, 0);
    assert.equal(staffDetail.data.project.approval.total_amount, 0);

    const createAcc = await reqJson<'member'>(
      baseUrl,
      '/api/members',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Lan (Kế toán)',
          email: 'lan.kt@example.com',
          password: 'accpass123',
          role: 'accountant',
        }),
      },
      ownerDCookie
    );
    assert.equal(createAcc.status, 201);
    assert.equal(createAcc.data.member.role, 'accountant');

    const accLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'lan.kt@example.com', password: 'accpass123' }),
    });
    assert.equal(accLogin.status, 200);
    const accCookie = accLogin.setCookie.split(';')[0];

    const accDetail = await reqJson<'project'>(baseUrl, `/api/projects/${s6Prj.id}`, {}, accCookie);
    assert.equal(accDetail.data.project.total_amount, 3000000);
    assert.equal(accDetail.data.project.deposit_amount, 1000000);

    const accConfirm = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${s6Prj.id}/confirm-deposit`,
      { method: 'POST' },
      accCookie
    );
    assert.equal(accConfirm.status, 200);
    assert.equal(accConfirm.data.project.deposit_status, 'confirmed');

    const accForbiddenDel = await reqJson(baseUrl, `/api/projects/${s6Prj.id}`, { method: 'DELETE' }, accCookie);
    assert.equal(accForbiddenDel.status, 403);

    const staffCompleteForbidden = await reqJson(
      baseUrl,
      `/api/projects/${s6Prj.id}/complete`,
      { method: 'POST', body: JSON.stringify({}) },
      staffNewCookie
    );
    assert.equal(staffCompleteForbidden.status, 403);

    const accComplete = await reqJson<'project'>(
      baseUrl,
      `/api/projects/${s6Prj.id}/complete`,
      { method: 'POST', body: JSON.stringify({ settlePayment: true, note: 'Đã giao' }) },
      accCookie
    );
    assert.equal(accComplete.status, 200);
    assert.equal(accComplete.data.project.status, 'completed');
    assert.equal(accComplete.data.project.payment_status, 'settled');

    // Synced upgrade request term & anti-spam upsert
    const upg6m = await reqJson<'term' | 'transferCode'>(
      baseUrl,
      '/api/billing/request-upgrade',
      { method: 'POST', body: JSON.stringify({ contactPhone: '0909888777', term: '6m', note: 'Gói 6 tháng' }) },
      cookieB
    );
    assert.equal(upg6m.status, 200);
    assert.equal(upg6m.data.term, '6m');
    assert.ok(upg6m.data.transferCode.endsWith(' 6M'));

    const upg1y = await reqJson<'term'>(
      baseUrl,
      '/api/billing/request-upgrade',
      { method: 'POST', body: JSON.stringify({ contactPhone: '0909888777', term: '1y', note: 'Đổi lên 1 năm' }) },
      cookieB
    );
    assert.equal(upg1y.status, 200);
    assert.equal(upg1y.data.term, '1y');
    const pendingRowsForB = db.prepare<{id: string; term: string; amount: number}>("SELECT id, term, amount FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending'").all(studioBId);
    assert.equal(pendingRowsForB.length, 1);

    const request = pendingRowsForB[0];
    const approval = { action: 'activate_pro', term: request.term, amount: request.amount,
      days: 365, requestId: request.id, bankReference: 'TEST-BANK-001' };
    const approvePayment = (body: object) => reqJson(baseUrl, `/api/admin/workspaces/${studioBId}/subscription`,
      { method: 'POST', body: JSON.stringify(body) }, adminCookie);
    assert.equal((await approvePayment({ ...approval, amount: request.amount + 1 })).status, 409);
    assert.equal((await approvePayment({ ...approval, action: 'unknown' })).status, 400);
    assert.equal((await approvePayment({ ...approval, days: -1 })).status, 400);
    const attempts = await Promise.all([approvePayment(approval), approvePayment(approval)]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
    assert.equal((await approvePayment({ ...approval, bankReference: 'TEST-BANK-002' })).status, 409);
    assert.equal((await approvePayment({ ...approval, requestId: null, bankReference: ' test-bank-001 ' })).status, 409);
    assert.equal(db.prepare<{n: number}>('SELECT COUNT(*) AS n FROM billing_transactions WHERE bank_reference = ?')
      .get(approval.bankReference)?.n, 1);

    // Admin billing ledger, backup, CSV export & suspend workflow
    const dashAfter = await reqJson<'billingTransactions' | 'stats' | 'workspaces'>(baseUrl, '/api/admin/dashboard', {}, adminCookie);
    assert.equal(dashAfter.status, 200);
    assert.ok(dashAfter.data.billingTransactions.length >= 1);
    assert.ok(dashAfter.data.stats.totalRevenue >= 99000);

    const csvWsRes = await fetch(`${baseUrl}/api/admin/export/workspaces.csv`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(csvWsRes.status, 200);
    const csvWsText = await csvWsRes.text();
    assert.ok(csvWsText.includes('Tên xưởng') && csvWsText.includes(studioBId));

    const backupRes = await reqJson<'backup'>(baseUrl, '/api/admin/backup', { method: 'POST' }, adminCookie);
    assert.equal(backupRes.status, 200);
    assert.ok(backupRes.data.backup.sizeBytes > 0);

    const suspendRes = await reqJson<'workspace'>(
      baseUrl,
      `/api/admin/workspaces/${studioBId}/suspend`,
      { method: 'POST', body: JSON.stringify({ suspended: true }) },
      adminCookie
    );
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.data.workspace.is_suspended, true);

    const blockedSess = await reqJson(baseUrl, '/api/projects', {}, cookieB);
    assert.equal(blockedSess.status, 401);

    const blockedLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'lan.kt@example.com', password: 'accpass123' }),
    });
    assert.equal(blockedLogin.status, 200);

    const studioBRow = dashAfter.data.workspaces.find((w) => w.id === studioBId);
    const blockedShare = await reqJson(baseUrl, `/api/share/${token}`);
    assert.equal(blockedShare.status, 403);
    assert.ok(studioBRow);
    assert.ok(studioBRow.is_suspended === false);

    const unsuspendRes = await reqJson<'workspace'>(
      baseUrl,
      `/api/admin/workspaces/${studioBId}/suspend`,
      { method: 'POST', body: JSON.stringify({ suspended: false }) },
      adminCookie
    );
    assert.equal(unsuspendRes.status, 200);
    assert.equal(unsuspendRes.data.workspace.is_suspended, false);

    const restoredShare = await reqJson(baseUrl, `/api/share/${token}`);
    assert.equal(restoredShare.status, 200);

    const delAcc = await reqJson(
      baseUrl,
      '/api/auth/account',
      { method: 'DELETE', body: JSON.stringify({ password: 'newpass456' }) },
      newCookieC
    );
    assert.equal(delAcc.status, 200);
  } finally {
    await cleanup();
  }
});

test('v=12 Design Meta, Security Headers, 3D/GSAP Assets, Phone-first Auth, CSV Formula Sanitization & Rate Limit', async () => {
  const { baseUrl, db, dataDir, adminKey, cleanup } = await startTestServer();
  try {
    // 1. HTML security headers & v=12 asset tags on /, /p/:token, /admin
    for (const p of ['/', '/p/demo-tra-sua-may', '/admin']) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 200, `Expected 200 on ${p}`);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.ok((res.headers.get('permissions-policy') || '').includes('camera=()'));
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("default-src 'self'"), `Missing CSP on ${p}`);
      assert.ok(csp.includes("frame-ancestors 'none'"));
      const html = await res.text();
      assert.ok(html.includes('?v=15'), `Expected ?v=15 asset versioning in ${p}`);
      assert.ok(!html.includes('?v=14'), `Expected no stale ?v=14 asset versioning in ${p}`);
      assert.ok(html.includes('name="page-type" content="software"'));
      assert.ok(html.includes('/dist/theme.js'), `Expected theme-init.js?v=15 on ${p}`);
      assert.ok(html.includes('/css/tokens.css?v=15'), `Expected tokens.css?v=15 on ${p}`);
      assert.ok(html.includes('/css/base.css?v=15'), `Expected base.css?v=15 on ${p}`);
      assert.ok(html.includes('/css/lucian-v15.css?v=15'), `Expected lucian-v15.css?v=15 on ${p}`);
      const entry = p === '/' ? 'index' : p === '/admin' ? 'admin' : 'review';
      assert.ok(html.includes(`/dist/${entry}.js`), `Expected React entry on ${p}`);
      if (p === '/') {
        assert.ok(html.includes('/css/landing.css?v=15'), 'Expected landing.css?v=15 on /');
        assert.ok(html.includes('/css/studio.css?v=15'), 'Expected studio.css?v=15 on /');
      } else {
        assert.ok(html.includes('/css/review-admin.css?v=15'), `Expected review-admin.css?v=15 on ${p}`);
      }
    }

    for (const assetPath of [
      '/dist/theme.js',
      '/css/tokens.css?v=15',
      '/css/base.css?v=15',
      '/css/landing.css?v=15',
      '/css/studio.css?v=15',
      '/css/review-admin.css?v=15',
      '/css/lucian-v15.css?v=15',
      '/dist/index.js',
      '/dist/review.js',
      '/dist/admin.js',
    ]) {
      const assetRes = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(assetRes.status, 200, `Expected HTTP 200 on ${assetPath}`);
    }

    const healthRes = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.data.billing?.support_phone, 'Expected billing.support_phone from /api/billing/info');

    // 2. Phone-first signup (no email) + normalized phone login (+84 vs 0) + CSV injection protection
    const evilName = "=CMD|'/C calc'!A0";
    const regPhoneOnly = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: evilName,
        phone: '0912 345 678',
        email: '',
        password: 'password123',
      }),
    });
    assert.equal(regPhoneOnly.status, 201);
    assert.equal(regPhoneOnly.data.workspace.name, evilName);
    assert.ok(regPhoneOnly.data.workspace.owner_email.endsWith('@zalo.chotmau.local'));
    const storedHashRow = db.prepare<{password_hash: string}>('SELECT password_hash FROM workspaces WHERE id = ?').get(regPhoneOnly.data.workspace.id);
    assert.ok(storedHashRow?.password_hash.startsWith('argon2id$'), 'Expected new accounts to use OWASP Argon2id');

    // Legacy scrypt hash backward compatibility + automatic upgrade to Argon2id on login
    const legacySalt = crypto.randomBytes(16).toString('hex');
    const legacyDerived = crypto.scryptSync('password123', legacySalt, 64).toString('hex');
    db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(`${legacySalt}:${legacyDerived}`, regPhoneOnly.data.workspace.id);
    const legacyMember = db.prepare<{id: string}>('SELECT id FROM workspace_members WHERE workspace_id = ? LIMIT 1').get(regPhoneOnly.data.workspace.id);
    if (legacyMember) {
      db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(`${legacySalt}:${legacyDerived}`, legacyMember.id);
    }

    const loginByIntlPhone = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: '+84912345678',
        password: 'password123',
      }),
    });
    assert.equal(loginByIntlPhone.status, 200);
    const phoneWsCookie = loginByIntlPhone.setCookie.split(';')[0];
    const upgradedMember = db.prepare<{password_hash: string}>('SELECT password_hash FROM workspace_members WHERE workspace_id = ? LIMIT 1').get(regPhoneOnly.data.workspace.id);
    assert.ok(upgradedMember?.password_hash.startsWith('argon2id$'), 'Expected legacy scrypt hash to auto-upgrade to Argon2id on login');

    // 3. Admin login -> CSV Formula Injection check & systemHealth.disk check
    const adminLogin = await enrollTestOwner(baseUrl, adminKey);
    assert.equal(adminLogin.status, 200);
    const adminCookie = adminLogin.setCookie.split(';')[0];

    const adminDash = await reqJson<'systemHealth'>(baseUrl, '/api/admin/dashboard', {}, adminCookie);
    assert.equal(adminDash.status, 200);
    assert.ok(adminDash.data.systemHealth.disk);
    assert.equal(typeof adminDash.data.systemHealth.disk.freeBytes, 'number');

    const csvRes = await fetch(`${baseUrl}/api/admin/export/workspaces.csv`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("'=CMD"), 'Expected CSV formula value to be prefixed with single quote');

    // 4. Create project -> test public write rate limiter (>30 POST/min -> 429)
    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: phoneWsCookie },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>',
    });
    assert.equal(uploadRes.status, 201);
    const { imagePath } = await uploadRes.json();

    const createPrj = await reqJson<'project'>(
      baseUrl,
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Tem Rate Limit Test',
          clientName: 'Khách RL',
          category: 'In nhanh',
          imagePath,
        }),
      },
      phoneWsCookie
    );
    assert.equal(createPrj.status, 201);
    const verId = createPrj.data.project.versions[0].id;
    const shareToken = createPrj.data.project.share_token;

    let got429 = false;
    for (let i = 0; i < 35; i += 1) {
      const rlRes = await reqJson(baseUrl, `/api/share/${shareToken}/annotations`, {
        method: 'POST',
        body: JSON.stringify({
          versionId: verId,
          authorName: 'Khách',
          xPercent: 50,
          yPercent: 50,
          content: `Pin test ${i}`,
        }),
      });
      if (rlRes.status === 429) {
        got429 = true;
        break;
      }
      assert.equal(rlRes.status, 201);
    }
    assert.ok(got429, 'Expected 429 Too Many Requests after 30 public annotation writes');

    // 5. Backup + Restore drill + integrity check + PII-scrubbing Sentry reporter test
    const restoreAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chotmau-restore-'));
    try {
      const snap = await runBackupSnapshot(dataDir, { maxKeep: 3 });
      assert.ok(snap.sizeBytes > 0);
      const restored = restoreBackupSnapshot(snap.backupDir, restoreAppDir);
      assert.equal(restored.ok, true);
      assert.equal(restored.integrity, 'ok');
      const expected = db.prepare<{count: number}>('SELECT count(*) AS count FROM projects').get();
      assert.ok(expected);
      const restoredCount = execFileSync('psql', ['-X', '-w', '-At', '-d', process.env.PGRESTORE_DATABASE!,
        '-c', 'SELECT count(*) FROM projects'], { encoding: 'utf8' });
      assert.equal(Number(restoredCount.trim()), expected.count);
      const uploadName = path.basename(imagePath);
      assert.deepEqual(fs.readFileSync(path.join(restoreAppDir, 'uploads', uploadName)),
        fs.readFileSync(path.join(dataDir, 'uploads', uploadName)));
    } finally {
      fs.rmSync(restoreAppDir, { recursive: true, force: true });
    }
    const disabledSentry = createSentryReporter('');
    assert.equal(disabledSentry.enabled, false);
    const badDsnSentry = createSentryReporter('not-a-valid-dsn');
    assert.equal(badDsnSentry.enabled, false);
  } finally {
    await cleanup();
  }
});

test('API checks browser origin before changing state', async () => {
  const app = await startTestServer();
  try {
    const logout = (headers: Record<string, string>) => fetch(app.baseUrl + '/api/auth/logout', { method: 'POST', headers });
    assert.equal((await logout({ Origin: 'https://external.invalid' })).status, 403);
    assert.equal((await logout({ Origin: 'null' })).status, 403);
    assert.equal((await logout({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await logout({ Origin: app.baseUrl })).status, 200);
  } finally {
    await app.cleanup();
  }
});

test('workspace cookies remain valid across the digest migration and expire on the server', async () => {
  const { baseUrl, db, cleanup } = await startTestServer();
  try {
    const login = await reqJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const cookie = login.setCookie.split(';')[0];
    const token = cookie.slice('chotmau_sid='.length);
    const digest = crypto.createHash('sha256').update(token).digest('hex');
    const stored = () => db.prepare<{ token: string }>('SELECT token FROM sessions').get()?.token;
    const access = (credential: string) => reqJson(baseUrl, '/api/projects', {}, credential);
    assert.equal(stored(), digest);
    assert.equal((await access('chotmau_sid=' + digest)).status, 401);

    db.prepare('UPDATE sessions SET token=? WHERE token=?').run(token, digest);
    openPostgres().close();
    openPostgres().close();
    assert.equal(stored(), digest);
    assert.equal((await access(cookie)).status, 200);
    db.prepare('UPDATE sessions SET expires_at=? WHERE token=?').run('2000-01-01T00:00:00.000Z', digest);
    assert.equal((await access(cookie)).status, 401);
    await reqJson(baseUrl, '/api/auth/logout', { method: 'POST' }, cookie);
    assert.equal(stored(), undefined);
  } finally {
    await cleanup();
  }
});

function createMockPayos() {
  let createCalls = 0;
  const links = new Map<number, {
    orderCode: number;
    amount: number;
    linkId: string;
    checkoutUrl: string;
    status: string;
    transactions: { amount: number; reference: string }[];
  }>();
  const provider = {
    paymentRequests: {
      async create(req: { orderCode: number; amount: number }) {
        createCalls += 1;
        const linkId = `plink_${req.orderCode}`;
        const checkoutUrl = `https://pay.payos.vn/web/${linkId}`;
        links.set(req.orderCode, {
          orderCode: req.orderCode,
          amount: req.amount,
          linkId,
          checkoutUrl,
          status: 'PENDING',
          transactions: [],
        });
        return {
          orderCode: req.orderCode,
          amount: req.amount,
          currency: 'VND',
          paymentLinkId: linkId,
          checkoutUrl,
        };
      },
      async get(code: number) {
        const entry = links.get(code);
        if (!entry) throw new Error('Not found');
        const paid = entry.status === 'PAID';
        return {
          id: entry.linkId,
          orderCode: entry.orderCode,
          amount: entry.amount,
          amountPaid: paid ? entry.amount : 0,
          amountRemaining: paid ? 0 : entry.amount,
          status: entry.status,
          transactions: entry.transactions,
        };
      },
    },
    webhooks: {
      async verify(body: Record<string, unknown>) {
        if (body.signature !== 'sig_valid') throw new Error('Bad signature');
        const data = body.data as Record<string, unknown>;
        return {
          code: String(data.code || body.code || '00'),
          orderCode: Number(data.orderCode),
          amount: Number(data.amount),
          currency: String(data.currency || 'VND'),
          paymentLinkId: String(data.paymentLinkId || ''),
          reference: String(data.reference || ''),
        };
      },
    },
  } as unknown as PaymentProvider;

  return {
    provider,
    links,
    getCreateCalls: () => createCalls,
    markPaid(code: number, reference: string, overrideAmount?: number) {
      const entry = links.get(code);
      if (!entry) throw new Error(`Missing link ${code}`);
      entry.status = 'PAID';
      entry.transactions = [{ amount: overrideAmount ?? entry.amount, reference }];
    },
    markStatus(code: number, status: string) {
      const entry = links.get(code);
      if (!entry) throw new Error(`Missing link ${code}`);
      entry.status = status;
    },
  };
}

function sendChunkedUpload(baseUrl: string, cookie: string, body: string) {
  const url = new URL('/api/upload', baseUrl);
  return new Promise<{ status: number; json: Record<string, unknown> }>((resolve, reject) => {
    const req = http.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'image/svg+xml',
        Cookie: cookie,
        'Transfer-Encoding': 'chunked',
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode || 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    const mid = Math.floor(body.length / 2);
    req.write(body.slice(0, mid));
    req.write(body.slice(mid));
    req.end();
  });
}

test('restored pre-payOS backup migrates legacy sessions, uploads, and payOS schema cleanly', async () => {
  if (process.env.DATABASE_URL) throw new Error('Use local PGHOST/PGUSER for isolated tests');
  const prev = {
    PGDATABASE: process.env.PGDATABASE,
    PGRESTORE_DATABASE: process.env.PGRESTORE_DATABASE,
    BACKUP_DIR: process.env.BACKUP_DIR,
  };
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chotmau-legacy-'));
  const srcDir = path.join(workDir, 'src-data');
  const restoreDir = path.join(workDir, 'restore-data');
  const backupsDir = path.join(workDir, 'backups');
  const srcDb = 'cm_test_' + crypto.randomBytes(8).toString('hex');
  const restoreDb = 'cm_test_' + crypto.randomBytes(8).toString('hex');
  let app: ReturnType<typeof createApp> | undefined;

  try {
    fs.mkdirSync(path.join(srcDir, 'uploads'), { recursive: true });
    execFileSync('createdb', ['-w', srcDb]);
    execFileSync('createdb', ['-w', restoreDb]);

    const schemaSql = path.resolve(process.cwd(), 'src/postgres/001_initial.sql');
    execFileSync('psql', ['-X', '-w', '-v', 'ON_ERROR_STOP=1', '-d', srcDb, '-f', schemaSql]);

    const rawToken = crypto.randomBytes(24).toString('hex');
    const svgPath = '/uploads/art-legacy-1.svg';
    fs.writeFileSync(path.join(srcDir, 'uploads', 'art-legacy-1.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"></svg>');

    const seedSql = `
      INSERT INTO workspaces (id, name, slug, owner_email, plan, created_at)
      VALUES ('ws_legacy', 'Xưởng Cũ', 'xuong-cu', 'legacy@example.com', 'free', '2026-11-01T00:00:00.000Z');
      INSERT INTO sessions (token, workspace_id, member_id, created_at, expires_at)
      VALUES ('${rawToken}', 'ws_legacy', '', '2026-11-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z');
      INSERT INTO projects (id, workspace_id, share_token, title, client_name, created_at, updated_at)
      VALUES ('prj_legacy', 'ws_legacy', 'tok_legacy', 'Đơn cũ trước payOS', 'Khách cũ', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');
      INSERT INTO versions (id, project_id, version_number, image_path, created_at)
      VALUES ('ver_legacy', 'prj_legacy', 1, '${svgPath}', '2026-11-01T00:00:00.000Z');
    `;
    execFileSync('psql', ['-X', '-w', '-v', 'ON_ERROR_STOP=1', '-d', srcDb, '-c', seedSql]);

    process.env.PGDATABASE = srcDb;
    process.env.BACKUP_DIR = backupsDir;
    const snap = await runBackupSnapshot(srcDir);

    process.env.PGRESTORE_DATABASE = restoreDb;
    const restored = restoreBackupSnapshot(snap.backupDir, restoreDir);
    assert.equal(restored.ok, true);

    process.env.PGDATABASE = restoreDb;
    const mockPayos = createMockPayos();
    app = createApp({
      dataDir: restoreDir,
      adminKey: 'test-admin-legacy-key',
      paymentConfig: { provider: mockPayos.provider, origin: 'https://app.chotmau.test' },
    });
    await new Promise<void>((resolve, reject) => app!.server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const addr = app.server.address();
    assert.ok(addr && typeof addr !== 'string');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    assert.ok(app.db.prepare<{ reg: string | null }>("SELECT to_regclass('public.payos_orders') AS reg").get()?.reg);
    assert.ok(app.db.prepare<{ reg: string | null }>("SELECT to_regclass('public.workspace_uploads') AS reg").get()?.reg);
    const backfilled = app.db.prepare<{ workspace_id: string }>('SELECT workspace_id FROM workspace_uploads WHERE image_path = ?').get(svgPath);
    assert.equal(backfilled?.workspace_id, 'ws_legacy');

    const digest = crypto.createHash('sha256').update(rawToken).digest('hex');
    assert.equal(app.db.prepare<{ token: string }>('SELECT token FROM sessions WHERE workspace_id = ?').get('ws_legacy')?.token, digest);

    const legacyCookie = `chotmau_sid=${rawToken}`;
    const listRes = await reqJson<'projects'>(baseUrl, '/api/projects', {}, legacyCookie);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.projects[0].id, 'prj_legacy');

    const checkoutRes = await reqJson<'orderCode'>(
      baseUrl,
      '/api/billing/payos/checkout',
      { method: 'POST', body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }) },
      legacyCookie
    );
    assert.equal(checkoutRes.status, 200);
    const link = mockPayos.links.get(checkoutRes.data.orderCode)!;
    const whRes = await reqJson(baseUrl, '/api/billing/payos/webhook', {
      method: 'POST',
      body: JSON.stringify({
        success: true,
        code: '00',
        signature: 'sig_valid',
        data: { code: '00', orderCode: link.orderCode, amount: link.amount, currency: 'VND', paymentLinkId: link.linkId, reference: 'FT-LEGACY-01' },
      }),
    });
    assert.equal(whRes.status, 200);

    const meRes = await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, legacyCookie);
    assert.equal(meRes.data.workspace.plan, 'pro');

    const regOther = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Khác', phone: '0908887766', password: 'password123' }),
    });
    assert.equal(regOther.status, 201);
    const otherCookie = regOther.setCookie.split(';')[0];
    const stealLegacy = await reqJson<'code'>(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Trộm file cũ', clientName: 'Khách', imagePath: svgPath }),
    }, otherCookie);
    assert.equal(stealLegacy.status, 403);
    assert.equal(stealLegacy.data.code, 'FORBIDDEN');
  } finally {
    if (app) {
      await new Promise<void>((resolve) => app!.server.close(() => resolve()));
      app.db.close();
    }
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const dbName of [srcDb, restoreDb]) {
      try { execFileSync('dropdb', ['-w', dbName]); } catch {}
    }
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('upload ownership isolation, safe account deletion, and upload-time storage quota guard', async () => {
  const { baseUrl, uploadsDir, cleanup } = await startTestServer({ freeStorageLimitBytes: 1500 });
  try {
    const regA = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Upload A', phone: '0911000111', password: 'passwordA' }),
    });
    const cookieA = regA.setCookie.split(';')[0];
    const regB = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Upload B', phone: '0911000222', password: 'passwordB' }),
    });
    const cookieB = regB.setCookie.split(';')[0];

    const smallSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"></svg>';
    const upA1 = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieA },
      body: smallSvg,
    });
    assert.equal(upA1.status, 201);
    const { imagePath: imgA1 } = await upA1.json() as { imagePath: string };

    const upA2 = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieA },
      body: smallSvg,
    });
    assert.equal(upA2.status, 201);
    const { imagePath: imgAUnattached } = await upA2.json() as { imagePath: string };

    const prjA = await reqJson<'project'>(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Đơn A', clientName: 'Khách A', imagePath: imgA1 }),
    }, cookieA);
    assert.equal(prjA.status, 201);

    const svg1000 = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><!-- ${'x'.repeat(900)} --></svg>`;
    const upB = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieB },
      body: svg1000,
    });
    assert.equal(upB.status, 201);
    const { imagePath: imgB } = await upB.json() as { imagePath: string };

    const prjB = await reqJson<'project'>(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Đơn B', clientName: 'Khách B', imagePath: imgB }),
    }, cookieB);
    assert.equal(prjB.status, 201);

    // Cross-workspace image reuse rejected on project creation, demo asset reuse, and addVersion
    assert.equal((await reqJson(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Cross attached', clientName: 'K', imagePath: imgA1 }),
    }, cookieB)).status, 403);
    assert.equal((await reqJson(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Cross unattached', clientName: 'K', imagePath: imgAUnattached }),
    }, cookieB)).status, 403);
    assert.equal((await reqJson(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Cross demo', clientName: 'K', imagePath: '/uploads/demo-moc-mien-v2.svg' }),
    }, cookieB)).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/projects/${prjB.data.project.id}/versions`, {
      method: 'POST',
      body: JSON.stringify({ imagePath: imgA1, note: 'Steal' }),
    }, cookieB)).status, 403);

    // Account deletion cleans up Studio A's attached + unattached files, keeps Studio B's intact
    const delA = await reqJson(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: 'passwordA' }),
    }, cookieA);
    assert.equal(delA.status, 200);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgA1))), false);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgAUnattached))), false);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgB))), true);

    // Upload-time quota enforcement (with Content-Length AND chunked streaming without Content-Length)
    const svg700 = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><!-- ${'y'.repeat(620)} --></svg>`;
    const overCl = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieB },
      body: svg700,
    });
    assert.equal(overCl.status, 402);
    assert.equal(((await overCl.json()) as { code?: string }).code, 'PLAN_LIMIT_REACHED');

    const overChunked = await sendChunkedUpload(baseUrl, cookieB, svg700);
    assert.equal(overChunked.status, 402);
    assert.equal(overChunked.json.code, 'PLAN_LIMIT_REACHED');

    const remainingFiles = fs.readdirSync(uploadsDir).filter((f) => !f.startsWith('demo-'));
    assert.deepEqual(remainingFiles, [path.posix.basename(imgB)]);
  } finally {
    await cleanup();
  }
});

test('payOS checkout, history RBAC, signature, amount mismatch, replay, concurrency, missed webhook, expiry, and admin refund', async () => {
  const mockPayos = createMockPayos();
  const { baseUrl, db, adminKey, cleanup } = await startTestServer({
    paymentConfig: { provider: mockPayos.provider, origin: 'https://app.chotmau.test' },
  });
  try {
    const infoRes = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(infoRes.status, 200);
    assert.equal(infoRes.data.billing.payosEnabled, true);

    const demoLogin = await reqJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const demoCookie = demoLogin.setCookie.split(';')[0];
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/orders', {}, demoCookie)).status, 403);
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }),
    }, demoCookie)).status, 403);

    const regE = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng E PayOS', phone: '0922111222', email: 'e@payos.test', password: 'passwordE' }),
    });
    const cookieE = regE.setCookie.split(';')[0];
    const wsEId = regE.data.workspace.id;

    const regF = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng F Expired', phone: '0922333444', password: 'passwordF' }),
    });
    const cookieF = regF.setCookie.split(';')[0];

    // Staff & accountant RBAC blocked from payment actions
    await reqJson(baseUrl, '/api/members', {
      method: 'POST',
      body: JSON.stringify({ name: 'Kế toán E', email: 'kt.e@payos.test', password: 'password123', role: 'accountant' }),
    }, cookieE);
    const ktLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'kt.e@payos.test', password: 'password123' }),
    });
    const ktCookie = ktLogin.setCookie.split(';')[0];
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/orders', {}, ktCookie)).status, 403);
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }),
    }, ktCookie)).status, 403);

    // Submit pending manual upgrade request to verify payOS settlement clears it
    await reqJson(baseUrl, '/api/billing/request-upgrade', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', contactPhone: '0922111222' }),
    }, cookieE);

    // Concurrent checkout with identical requestKey creates only 1 provider link
    const reqKey1 = crypto.randomUUID();
    const [co1a, co1b] = await Promise.all([
      reqJson<'orderCode' | 'checkoutUrl'>(baseUrl, '/api/billing/payos/checkout', {
        method: 'POST',
        body: JSON.stringify({ term: '1m', requestKey: reqKey1 }),
      }, cookieE),
      reqJson<'orderCode' | 'checkoutUrl'>(baseUrl, '/api/billing/payos/checkout', {
        method: 'POST',
        body: JSON.stringify({ term: '1m', requestKey: reqKey1 }),
      }, cookieE),
    ]);
    assert.equal(co1a.status, 200);
    assert.equal(co1b.status, 200);
    assert.equal(co1a.data.orderCode, co1b.data.orderCode);
    assert.equal(co1a.data.checkoutUrl, co1b.data.checkoutUrl);
    assert.equal(mockPayos.getCreateCalls(), 1);
    const code1 = co1a.data.orderCode;
    const link1 = mockPayos.links.get(code1)!;

    // Reusing same requestKey with different term -> 409
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '6m', requestKey: reqKey1 }),
    }, cookieE)).status, 409);

    // Cross-workspace order isolation
    const ordersF = await reqJson<'orders'>(baseUrl, '/api/billing/payos/orders', {}, cookieF);
    assert.equal(ordersF.data.orders.length, 0);
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/reconcile', {
      method: 'POST',
      body: JSON.stringify({ orderCode: code1 }),
    }, cookieF)).status, 404);

    // Webhook edge cases: invalid sig, unknown probe, amount/currency/link mismatch, external Origin allowed
    const sendWebhook = (payload: object, origin?: string) => reqJson(baseUrl, '/api/billing/payos/webhook', {
      method: 'POST',
      headers: origin ? { Origin: origin } : undefined,
      body: JSON.stringify(payload),
    });
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'bad_sig',
      data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'VND', paymentLinkId: link1.linkId, reference: 'FT-BAD' },
    })).status, 401);
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: 99999999, amount: 10000, currency: 'VND', paymentLinkId: 'probe', reference: 'PROBE' },
    }, 'https://api-merchant.payos.vn')).status, 200);
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: code1, amount: 1000, currency: 'VND', paymentLinkId: link1.linkId, reference: 'FT-LOW' },
    })).status, 409);
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'USD', paymentLinkId: link1.linkId, reference: 'FT-USD' },
    })).status, 409);
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'VND', paymentLinkId: 'wrong_link', reference: 'FT-LINK' },
    })).status, 409);

    // Concurrent webhook + reconcile settles atomically once (30 days, not 60)
    mockPayos.markPaid(code1, 'FT-RACE-01');
    const [whRace, recRace] = await Promise.all([
      sendWebhook({
        success: true, code: '00', signature: 'sig_valid',
        data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'VND', paymentLinkId: link1.linkId, reference: 'FT-RACE-01' },
      }, 'https://api-merchant.payos.vn'),
      reqJson<'status'>(baseUrl, '/api/billing/payos/reconcile', {
        method: 'POST',
        body: JSON.stringify({ orderCode: code1 }),
      }, cookieE),
    ]);
    assert.equal(whRace.status, 200);
    assert.equal(recRace.status, 200);
    assert.equal(recRace.data.status, 'PAID');

    const meAfter1 = await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, cookieE);
    assert.equal(meAfter1.data.workspace.plan, 'pro');
    assert.equal(meAfter1.data.workspace.pending_upgrade, null);
    assert.ok(meAfter1.data.workspace.days_remaining >= 29 && meAfter1.data.workspace.days_remaining <= 31);
    const exp1 = meAfter1.data.workspace.plan_expires_at;

    // Replay webhook on PAID order is idempotent
    const replay = await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'VND', paymentLinkId: link1.linkId, reference: 'FT-RACE-01' },
    });
    assert.equal(replay.status, 200);
    assert.equal((await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, cookieE)).data.workspace.plan_expires_at, exp1);
    assert.equal(db.prepare<{ n: number }>('SELECT COUNT(*) AS n FROM billing_transactions WHERE workspace_id = ?').get(wsEId)?.n, 1);

    // Missed webhook -> reconcile extends Pro by +180d
    const co2 = await reqJson<'orderCode'>(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '6m', requestKey: crypto.randomUUID() }),
    }, cookieE);
    const code2 = co2.data.orderCode;
    mockPayos.markPaid(code2, 'FT-MISSED-02');
    const rec2 = await reqJson<'status'>(baseUrl, '/api/billing/payos/reconcile', {
      method: 'POST',
      body: JSON.stringify({ orderCode: code2 }),
    }, cookieE);
    assert.equal(rec2.status, 200);
    assert.equal(rec2.data.status, 'PAID');
    const meAfter2 = await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, cookieE);
    assert.ok(meAfter2.data.workspace.days_remaining >= 209 && meAfter2.data.workspace.days_remaining <= 211);

    // Reusing existing bank_reference on a different pending order fails 409
    const coReuse = await reqJson<'orderCode'>(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }),
    }, cookieE);
    const linkReuse = mockPayos.links.get(coReuse.data.orderCode)!;
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: coReuse.data.orderCode, amount: linkReuse.amount, currency: 'VND', paymentLinkId: linkReuse.linkId, reference: 'FT-RACE-01' },
    })).status, 409);

    // Expired order on Studio F + account deletion allowed when no PAID/PENDING/REFUNDED orders exist
    const coExp = await reqJson<'orderCode'>(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }),
    }, cookieF);
    mockPayos.markStatus(coExp.data.orderCode, 'EXPIRED');
    const recExp = await reqJson<'status'>(baseUrl, '/api/billing/payos/reconcile', {
      method: 'POST',
      body: JSON.stringify({ orderCode: coExp.data.orderCode }),
    }, cookieF);
    assert.equal(recExp.status, 200);
    assert.equal(recExp.data.status, 'EXPIRED');

    assert.equal((await reqJson(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: 'passwordE' }),
    }, cookieE)).status, 409);
    assert.equal((await reqJson(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: 'passwordF' }),
    }, cookieF)).status, 200);

    // Seed one project in Studio E to confirm refunding back to free preserves existing projects
    const upE = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: cookieE },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"></svg>',
    });
    const { imagePath: imgE } = await upE.json() as { imagePath: string };
    assert.equal((await reqJson(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Đơn giữ sau hoàn tiền', clientName: 'Khách E', imagePath: imgE }),
    }, cookieE)).status, 201);

    // Admin full refund flow: 6m first (remains Pro ~30d), double-refund blocked (409), 1m next (reverts to free)
    const adminEnrolled = await enrollTestOwner(baseUrl, adminKey);
    const adminCookie = adminEnrolled.setCookie.split(';')[0];
    const tx1m = db.prepare<{ id: string }>('SELECT id FROM billing_transactions WHERE workspace_id = ? AND transfer_code = ?').get(wsEId, String(code1))!;
    const tx6m = db.prepare<{ id: string }>('SELECT id FROM billing_transactions WHERE workspace_id = ? AND transfer_code = ?').get(wsEId, String(code2))!;

    const ref6m = await reqJson<'workspace'>(baseUrl, `/api/admin/transactions/${tx6m.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ bankReference: 'RF-6M-001' }),
    }, adminCookie);
    assert.equal(ref6m.status, 200);
    assert.equal(ref6m.data.workspace.plan, 'pro');
    assert.ok(ref6m.data.workspace.days_remaining >= 28 && ref6m.data.workspace.days_remaining <= 32);
    assert.equal(db.prepare<{ status: string }>('SELECT status FROM payos_orders WHERE order_code = ?').get(code2)?.status, 'REFUNDED');

    assert.equal((await reqJson(baseUrl, `/api/admin/transactions/${tx6m.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ bankReference: 'RF-6M-DUP' }),
    }, adminCookie)).status, 409);

    const ref1m = await reqJson<'workspace'>(baseUrl, `/api/admin/transactions/${tx1m.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ bankReference: 'RF-1M-002' }),
    }, adminCookie);
    assert.equal(ref1m.status, 200);
    assert.equal(ref1m.data.workspace.plan, 'free');
    assert.equal(ref1m.data.workspace.plan_expires_at, '');
    assert.equal(db.prepare<{ status: string }>('SELECT status FROM payos_orders WHERE order_code = ?').get(code1)?.status, 'REFUNDED');

    const dashFinal = await reqJson<'stats' | 'billingTransactions'>(baseUrl, '/api/admin/dashboard', {}, adminCookie);
    assert.equal(dashFinal.data.stats.totalRevenue, 0);
    assert.equal(dashFinal.data.billingTransactions.length, 4);

    const projectsAfterRefund = await reqJson<'projects'>(baseUrl, '/api/projects', {}, cookieE);
    assert.equal(projectsAfterRefund.status, 200);
    assert.equal(projectsAfterRefund.data.projects.length, 1);
  } finally {
    await cleanup();
  }
});

test('Turnstile challenge configuration and verification edge cases', async () => {
  const prevEnv = {
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET: process.env.TURNSTILE_SECRET,
    TURNSTILE_HOSTNAME: process.env.TURNSTILE_HOSTNAME,
  };
  const realFetch = globalThis.fetch;
  let verifyResponder: () => Promise<Response> = async () => new Response(JSON.stringify({ success: false }), { status: 200 });

  const { baseUrl, adminKey, cleanup } = await startTestServer();
  try {
    // Partial config returns 503
    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    delete process.env.TURNSTILE_SECRET;
    delete process.env.TURNSTILE_HOSTNAME;
    assert.equal((await reqJson(baseUrl, '/api/auth/challenge')).status, 503);

    // Full config exercises siteverify outcomes
    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    process.env.TURNSTILE_SECRET = '1x0000000000000000000000000000000AA';
    process.env.TURNSTILE_HOSTNAME = 'app.chotmau.test';

    globalThis.fetch = (async (input, init) => {
      if (String(input) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        return verifyResponder();
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const challengeCfg = await reqJson<'sitekey'>(baseUrl, '/api/auth/challenge');
    assert.equal(challengeCfg.status, 200);
    assert.equal(challengeCfg.data.sitekey, '1x00000000000000000000AA');

    // Missing token -> 403
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123' }),
    })).status, 403);

    // Action mismatch -> 403
    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'login', hostname: 'app.chotmau.test' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-1' }),
    })).status, 403);

    // Hostname mismatch -> 403
    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'register', hostname: 'evil.invalid' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-2' }),
    })).status, 403);

    // Upstream failure -> 503
    verifyResponder = async () => new Response('down', { status: 500 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-3' }),
    })).status, 503);

    // Valid token -> 201 on register & 200 on admin setup
    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'register', hostname: 'app.chotmau.test' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-ok' }),
    })).status, 201);

    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'admin_setup', hostname: 'app.chotmau.test' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/admin/setup', {
      method: 'POST',
      body: JSON.stringify({ key: adminKey, 'cf-turnstile-response': 'tok-adm' }),
    })).status, 200);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await cleanup();
  }
});
