import { execFileSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ResponseFields } from './response-fields.js';
import { openPostgres } from '../src/postgres/database.js';
import { StoreBase } from '../src/store-base.js';
import { createApp } from '../src/server.js';
import type { PaymentProvider } from '../src/payos.js';
import { runBackupSnapshot, restoreBackupSnapshot } from '../src/backup.js';
import { createSentryReporter } from '../src/sentry.js';
import { liveOtpMailer, smtpOtpMailer, type OtpEmailMessage } from '../src/otp.js';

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
    ({ server, db, adminKey, uploadsDir } = createApp({ dataDir: tempDir, adminKey: 'test-admin-secret-key', otpMailer: null, ...options }));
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
    const health = await reqJson<'ok'>(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const unauthProjects = await reqJson(baseUrl, '/api/projects');
    assert.equal(unauthProjects.status, 401);

    const demoLogin = await reqJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    assert.equal(demoLogin.status, 200);
    assert.ok(demoLogin.setCookie.includes('chotmau_sid='));
    const demoCookie = demoLogin.setCookie.split(';')[0];

    const demoList = await reqJson<'projects'>(baseUrl, '/api/projects', {}, demoCookie);
    assert.equal(demoList.status, 200);
    assert.equal(demoList.data.projects.length, 2);
    const demoProjectId = demoList.data.projects[0].id;

    const regB = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng In Sao Việt',
        phone: '0987654321',
        email: 'saoviet@example.com',
        password: 'secret123',
        privacyConsent: '1',
      }),
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.setCookie.split(';')[0];

    const listB = await reqJson<'projects'>(baseUrl, '/api/projects', {}, cookieB);
    assert.equal(listB.data.projects.length, 0);

    const crossAccess = await reqJson(baseUrl, `/api/projects/${demoProjectId}`, {}, cookieB);
    assert.equal(crossAccess.status, 404);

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

    const crossPatch = await reqJson(
      baseUrl,
      `/api/annotations/${pinRes.data.annotation.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) },
      demoCookie
    );
    assert.equal(crossPatch.status, 404);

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

    for (const p of ['/', '/p/demo-tra-sua-may', '/css/tokens.css', '/css/base.css', '/dist/index.js', '/dist/review.js']) {
      const pageRes = await fetch(`${baseUrl}${p}`);
      assert.equal(pageRes.status, 200, `Expected 200 for ${p}`);
    }
    const directUploadRes = await fetch(`${baseUrl}/uploads/demo-banghieu-v2.svg`);
    assert.equal(directUploadRes.status, 404);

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

    const studioCReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng C',
        email: 'xuongc@example.com',
        password: 'password123',
        privacyConsent: '1',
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

    const rotated = await reqJson<'project'>(baseUrl, `/api/projects/${pinPrj.id}/rotate-token`, { method: 'POST' }, cookieC);
    assert.equal(rotated.status, 200);
    assert.notEqual(rotated.data.project.share_token, pinPrj.share_token);
    const oldTokenRes = await reqJson(baseUrl, `/api/share/${pinPrj.share_token}`);
    assert.equal(oldTokenRes.status, 404);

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

    const studioDReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng D Đa Trang',
        email: 'xuongd@example.com',
        password: 'password123',
        privacyConsent: '1',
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

    const shareMulti = await reqJson<'project'>(baseUrl, `/api/share/${multiPrj.share_token}`);
    assert.equal(shareMulti.status, 200);
    const headMedia = await fetch(`${baseUrl}${shareMulti.data.project.versions[0].pages[1].image_path}`, {
      method: 'HEAD',
    });
    assert.equal(headMedia.status, 200);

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

    const staffLogin = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'tuan.staff@example.com', password: 'staffpass123' }),
    });
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.data.workspace.current_member.role, 'staff');
    const staffCookie = staffLogin.setCookie.split(';')[0];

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

    const demoReset = await reqJson(baseUrl, '/api/auth/demo/reset', { method: 'POST' }, demoCookie);
    assert.equal(demoReset.status, 200);
    const demoListAfterReset = await reqJson<'projects'>(baseUrl, '/api/projects', {}, demoCookie);
    assert.equal(demoListAfterReset.status, 200);
    const demo1 = demoListAfterReset.data.projects.find((p) => p.id === 'prj_demo1');
    assert.ok(demo1);
    assert.equal(demo1.status, 'pending_review');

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

    const unlock1 = await reqJson(baseUrl, `/api/share/${s6Prj.share_token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ pin: '1357' }),
    });
    assert.equal(unlock1.status, 200);
    const pinCookie1 = unlock1.setCookie.split(';')[0];

    const shareUnlocked = await reqJson<'project'>(baseUrl, `/api/share/${s6Prj.share_token}`, {}, pinCookie1);
    assert.equal(shareUnlocked.data.project.lockedByPin, false);
    assert.equal(shareUnlocked.data.project.total_amount, 0);
    assert.equal(shareUnlocked.data.project.internal_note, '');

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

    const prematureDeposit = await reqJson(
      baseUrl,
      `/api/projects/${s6Prj.id}/confirm-deposit`,
      { method: 'POST' },
      ownerDCookie
    );
    assert.equal(prematureDeposit.status, 400);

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
    assert.equal(okApprove.data.project.approval.total_amount, 0);
    const studioAfterAppr = await reqJson<'project'>(baseUrl, `/api/projects/${s6Prj.id}`, {}, ownerDCookie);
    assert.equal(studioAfterAppr.data.project.approval.total_amount, 3000000);
    assert.equal(studioAfterAppr.data.project.approval.deposit_amount, 1000000);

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

    const replyRes = await reqJson(
      baseUrl,
      `/api/annotations/${page2Pin.data.annotation.id}/replies`,
      { method: 'POST', body: JSON.stringify({ content: 'Dạ xưởng đã sửa thành 65k rồi ạ' }) },
      staffNewCookie
    );
    assert.equal(replyRes.status, 201);
    const shareWithReply = await reqJson<'project'>(baseUrl, `/api/share/${multiPrj.share_token}`);
    assert.equal(shareWithReply.data.project.versions[0].annotations[0].replies.length, 1);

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
          legal_entity_name: 'Công ty TNHH ChốtMẫu',
          legal_tax_id: '0312345678',
        }),
      },
      adminCookie
    );
    assert.equal(saveCfg.status, 200);

    const pubBilling = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(pubBilling.status, 200);
    assert.equal(pubBilling.data.billing.billing_bank_account, '1020304050');
    assert.equal(pubBilling.data.billing.price_1m, 99000);
    assert.equal(pubBilling.data.billing.legal_entity_name, 'Công ty TNHH ChốtMẫu');
    assert.equal(pubBilling.data.billing.legal_tax_id, '0312345678');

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
        assert.ok((res.headers.get('x-robots-tag') || '').includes('noindex'), `Expected X-Robots-Tag noindex on ${p}`);
      }
    }

    for (const legalPath of ['/chinh-sach', '/bao-mat']) {
      const legalRes = await fetch(`${baseUrl}${legalPath}`);
      assert.equal(legalRes.status, 200, `Expected 200 on ${legalPath}`);
      assert.equal(legalRes.headers.get('x-frame-options'), 'DENY');
      assert.ok((legalRes.headers.get('content-security-policy') || '').includes("default-src 'self'"));
      const legalHtml = await legalRes.text();
      assert.ok(legalHtml.includes('/dist/legal.js'), `Expected legal.js on ${legalPath}`);
    }

    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    assert.ok((robotsRes.headers.get('content-type') || '').includes('text/plain'));
    const robotsText = await robotsRes.text();
    assert.ok(robotsText.includes('Disallow: /p/') && robotsText.includes('Disallow: /admin'));

    for (const assetPath of [
      '/dist/theme.js',
      '/favicon.svg',
      '/artwork/og-share.svg',
      '/css/tokens.css?v=15',
      '/css/base.css?v=15',
      '/css/landing.css?v=15',
      '/css/studio.css?v=15',
      '/css/review-admin.css?v=15',
      '/css/admin.css?v=15',
      '/css/lucian-v15.css?v=15',
      '/dist/index.js',
      '/dist/review.js',
      '/dist/admin.js',
      '/dist/legal.js',
    ]) {
      const assetRes = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(assetRes.status, 200, `Expected HTTP 200 on ${assetPath}`);
    }

    const healthRes = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.data.billing?.support_phone, 'Expected billing.support_phone from /api/billing/info');

    const unconsentedReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng chưa đồng ý',
        phone: '0912 345 679',
        password: 'password123',
        privacyConsent: false,
      }),
    });
    assert.equal(unconsentedReg.status, 400);

    const evilName = "=CMD|'/C calc'!A0";
    const regPhoneOnly = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: evilName,
        phone: '0912 345 678',
        email: '',
        password: 'password123',
        privacyConsent: '1',
      }),
    });
    assert.equal(regPhoneOnly.status, 201);
    assert.equal(regPhoneOnly.data.workspace.name, evilName);
    assert.ok(regPhoneOnly.data.workspace.owner_email.endsWith('@zalo.chotmau.local'));
    const storedHashRow = db.prepare<{password_hash: string}>('SELECT password_hash FROM workspaces WHERE id = ?').get(regPhoneOnly.data.workspace.id);
    assert.ok(storedHashRow?.password_hash.startsWith('argon2id$'), 'Expected new accounts to use OWASP Argon2id');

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
      body: JSON.stringify({ name: 'Xưởng Khác', phone: '0908887766', password: 'password123', privacyConsent: '1' }),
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
      body: JSON.stringify({ name: 'Xưởng Upload A', phone: '0911000111', password: 'passwordA', privacyConsent: '1' }),
    });
    const cookieA = regA.setCookie.split(';')[0];
    const regB = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Upload B', phone: '0911000222', password: 'passwordB', privacyConsent: '1' }),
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

    const delA = await reqJson(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: 'passwordA' }),
    }, cookieA);
    assert.equal(delA.status, 200);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgA1))), false);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgAUnattached))), false);
    assert.equal(fs.existsSync(path.join(uploadsDir, path.posix.basename(imgB))), true);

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
      body: JSON.stringify({ name: 'Xưởng E PayOS', phone: '0922111222', email: 'e@payos.test', password: 'passwordE', privacyConsent: '1' }),
    });
    const cookieE = regE.setCookie.split(';')[0];
    const wsEId = regE.data.workspace.id;

    const regF = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng F Expired', phone: '0922333444', password: 'passwordF', privacyConsent: '1' }),
    });
    const cookieF = regF.setCookie.split(';')[0];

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

    await reqJson(baseUrl, '/api/billing/request-upgrade', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', contactPhone: '0922111222' }),
    }, cookieE);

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

    assert.equal((await reqJson(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '6m', requestKey: reqKey1 }),
    }, cookieE)).status, 409);

    const ordersF = await reqJson<'orders'>(baseUrl, '/api/billing/payos/orders', {}, cookieF);
    assert.equal(ordersF.data.orders.length, 0);
    assert.equal((await reqJson(baseUrl, '/api/billing/payos/reconcile', {
      method: 'POST',
      body: JSON.stringify({ orderCode: code1 }),
    }, cookieF)).status, 404);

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

    const replay = await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: code1, amount: link1.amount, currency: 'VND', paymentLinkId: link1.linkId, reference: 'FT-RACE-01' },
    });
    assert.equal(replay.status, 200);
    assert.equal((await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, cookieE)).data.workspace.plan_expires_at, exp1);
    assert.equal(db.prepare<{ n: number }>('SELECT COUNT(*) AS n FROM billing_transactions WHERE workspace_id = ?').get(wsEId)?.n, 1);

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

    const coReuse = await reqJson<'orderCode'>(baseUrl, '/api/billing/payos/checkout', {
      method: 'POST',
      body: JSON.stringify({ term: '1m', requestKey: crypto.randomUUID() }),
    }, cookieE);
    const linkReuse = mockPayos.links.get(coReuse.data.orderCode)!;
    assert.equal((await sendWebhook({
      success: true, code: '00', signature: 'sig_valid',
      data: { code: '00', orderCode: coReuse.data.orderCode, amount: linkReuse.amount, currency: 'VND', paymentLinkId: linkReuse.linkId, reference: 'FT-RACE-01' },
    })).status, 409);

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

    const dashFinal = await reqJson<'stats' | 'billingTransactions' | 'revenueByMonth' | 'payosOrders'>(baseUrl, '/api/admin/dashboard', {}, adminCookie);
    assert.equal(dashFinal.data.stats.totalRevenue, 0);
    assert.equal(dashFinal.data.billingTransactions.length, 4);
    assert.equal(dashFinal.data.revenueByMonth.length, 6);
    assert.ok(Array.isArray(dashFinal.data.payosOrders) && dashFinal.data.payosOrders.length >= 2);
    assert.equal(typeof dashFinal.data.stats.conversionRatePct, 'number');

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
    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    delete process.env.TURNSTILE_SECRET;
    delete process.env.TURNSTILE_HOSTNAME;
    assert.equal((await reqJson(baseUrl, '/api/auth/challenge')).status, 503);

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

    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123' }),
    })).status, 403);

    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'login', hostname: 'app.chotmau.test' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-1' }),
    })).status, 403);

    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'register', hostname: 'evil.invalid' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-2' }),
    })).status, 403);

    verifyResponder = async () => new Response('down', { status: 500 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', 'cf-turnstile-response': 'tok-3' }),
    })).status, 503);

    verifyResponder = async () => new Response(JSON.stringify({ success: true, action: 'register', hostname: 'app.chotmau.test' }), { status: 200 });
    assert.equal((await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng TS', phone: '0933444555', password: 'password123', privacyConsent: '1', 'cf-turnstile-response': 'tok-ok' }),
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

test('P1/P2 security, proxy IP rate-limit, RBAC, suspension, settings validation, CSV export & migration 004', async () => {
  const prevTrustProxy = process.env.TRUST_PROXY;
  process.env.TRUST_PROXY = '1';
  const { baseUrl, db, adminKey, cleanup } = await startTestServer();
  try {
    const missingConsent = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Thiếu Consent', phone: '0977111222', password: 'password123' }),
    });
    assert.equal(missingConsent.status, 400);

    const regOwner = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng Kiểm Định',
        phone: '0977333444',
        password: 'password123',
        privacyConsent: '1',
      }),
    });
    assert.equal(regOwner.status, 201);
    const ownerCookie = regOwner.setCookie.split(';')[0];
    const wsId = regOwner.data.workspace.id;

    const svgBody = `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"><!-- ${'a'.repeat(120)} --></svg>`;
    const upRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Cookie: ownerCookie },
      body: svgBody,
    });
    assert.equal(upRes.status, 201);
    const { imagePath } = await upRes.json() as { imagePath: string };
    const meRes = await reqJson<'workspace'>(baseUrl, '/api/auth/me', {}, ownerCookie);
    assert.equal(meRes.data.workspace.storage_bytes, Buffer.byteLength(svgBody, 'utf8'));

    const prjRes = await reqJson<'project'>(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Đơn PIN Proxy',
        clientName: 'Khách Proxy',
        imagePath,
        totalAmount: 1000000,
        depositAmount: 300000,
        accessPin: '1234',
      }),
    }, ownerCookie);
    assert.equal(prjRes.status, 201);
    const prj = prjRes.data.project;
    const fname = path.posix.basename(imagePath);

    for (let i = 1; i <= 8; i++) {
      const attempt = await reqJson(baseUrl, `/api/share/${prj.share_token}/unlock`, {
        method: 'POST',
        headers: { 'X-Forwarded-For': `198.51.100.${i}, 203.0.113.77` },
        body: JSON.stringify({ pin: '0000' }),
      });
      assert.equal(attempt.status, 403, `Expected 403 on PIN attempt #${i}`);
    }
    const blockedByLastHop = await reqJson(baseUrl, `/api/share/${prj.share_token}/unlock`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.99, 203.0.113.77' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(blockedByLastHop.status, 429);

    for (let i = 1; i <= 2; i++) {
      const extra = await reqJson(baseUrl, `/api/share/${prj.share_token}/unlock`, {
        method: 'POST',
        headers: { 'X-Forwarded-For': `203.0.113.${80 + i}` },
        body: JSON.stringify({ pin: '0000' }),
      });
      assert.equal(extra.status, 403);
    }
    const blockedByToken = await reqJson(baseUrl, `/api/share/${prj.share_token}/unlock`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.99' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(blockedByToken.status, 429);

    const staffCreate = await reqJson(baseUrl, '/api/members', {
      method: 'POST',
      body: JSON.stringify({ name: 'Thợ In', email: 'tho.rbac@example.com', password: 'password123', role: 'staff' }),
    }, ownerCookie);
    assert.equal(staffCreate.status, 201);
    const staffLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'tho.rbac@example.com', password: 'password123' }),
    });
    assert.equal(staffLogin.status, 200);
    const staffCookie = staffLogin.setCookie.split(';')[0];

    for (const payload of [
      { title: 'Staff giá', clientName: 'K', imagePath, totalAmount: 500000 },
      { title: 'Staff cọc', clientName: 'K', imagePath, depositAmount: 100000 },
      { title: 'Staff PIN', clientName: 'K', imagePath, accessPin: '5678' },
      { title: 'Staff ẩn giá', clientName: 'K', imagePath, hidePrice: true },
    ]) {
      assert.equal((await reqJson(baseUrl, '/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      }, staffCookie)).status, 403);
    }
    assert.equal((await reqJson(baseUrl, `/api/projects/${prj.id}`, {
      method: 'PUT',
      body: JSON.stringify({ hidePrice: true }),
    }, staffCookie)).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/projects/${prj.id}/rotate-token`, {
      method: 'POST',
    }, staffCookie)).status, 403);

    const adminLogin = await enrollTestOwner(baseUrl, adminKey);
    const adminCookie = adminLogin.setCookie.split(';')[0];

    const prjNoPinRes = await reqJson<'project'>(baseUrl, '/api/projects', {
      method: 'POST',
      body: JSON.stringify({ title: 'Đơn Suspend', clientName: 'Khách S', imagePath, depositAmount: 200000 }),
    }, ownerCookie);
    assert.equal(prjNoPinRes.status, 201);
    const sPrj = prjNoPinRes.data.project;

    const suspRes = await reqJson(baseUrl, `/api/admin/workspaces/${wsId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ suspended: true }),
    }, adminCookie);
    assert.equal(suspRes.status, 200);

    const validSig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    assert.equal((await reqJson(baseUrl, `/api/share/${sPrj.share_token}`)).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/share/${sPrj.share_token}/unlock`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.200' },
      body: JSON.stringify({ pin: '' }),
    })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/media/share/${sPrj.share_token}/${fname}`)).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/share/${sPrj.share_token}/annotations`, {
      method: 'POST',
      body: JSON.stringify({ versionId: sPrj.versions[0].id, xPercent: 50, yPercent: 50, content: 'Test' }),
    })).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/share/${sPrj.share_token}/approve`, {
      method: 'POST',
      body: JSON.stringify({ versionId: sPrj.versions[0].id, approverName: 'Khách', signatureData: validSig }),
    })).status, 403);
    assert.equal((await reqJson(baseUrl, `/api/share/${sPrj.share_token}/report-deposit`, {
      method: 'POST',
      body: JSON.stringify({ note: 'CK' }),
    })).status, 403);

    const initCfg = await reqJson(baseUrl, '/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        billing_bank_bin: '970436',
        billing_bank_account: '1122334455',
        billing_bank_owner: 'CHOTMAU TEST',
        support_phone: '0901000222',
        price_1m: 120000,
        legal_entity_name: 'Cty A',
        legal_email: 'phaply@chotmau.test',
      }),
    }, adminCookie);
    assert.equal(initCfg.status, 200);

    const partialCfg = await reqJson(baseUrl, '/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ legal_entity_name: 'Cty B' }),
    }, adminCookie);
    assert.equal(partialCfg.status, 200);
    const pubAfterPartial = await reqJson<'billing'>(baseUrl, '/api/billing/info');
    assert.equal(pubAfterPartial.data.billing.billing_bank_account, '1122334455');
    assert.equal(pubAfterPartial.data.billing.support_phone, '0901000222');
    assert.equal(pubAfterPartial.data.billing.price_1m, 120000);
    assert.equal(pubAfterPartial.data.billing.legal_entity_name, 'Cty B');

    assert.equal((await reqJson(baseUrl, '/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ legal_entity_name: 'x'.repeat(251) }),
    }, adminCookie)).status, 400);
    assert.equal((await reqJson(baseUrl, '/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ legal_email: 'not-an-email' }),
    }, adminCookie)).status, 400);

    const prevTgToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevBankAcc = process.env.BILLING_BANK_ACCOUNT;
    process.env.TELEGRAM_BOT_TOKEN = 'env-tg-token-keep';
    process.env.BILLING_BANK_ACCOUNT = '8899001122';
    try {
      db.prepare("DELETE FROM app_settings WHERE key IN ('telegram_bot_token', 'billing_bank_account')").run();
      const partialEnvCfg = await reqJson<'settings'>(baseUrl, '/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ legal_entity_name: 'Cty C' }),
      }, adminCookie);
      assert.equal(partialEnvCfg.status, 200);
      assert.equal(partialEnvCfg.data.settings.telegram_bot_token, 'env-tg-token-keep');
      assert.equal(partialEnvCfg.data.settings.billing_bank_account, '8899001122');
      assert.equal(partialEnvCfg.data.settings.legal_entity_name, 'Cty C');
    } finally {
      if (prevTgToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevTgToken;
      if (prevBankAcc === undefined) delete process.env.BILLING_BANK_ACCOUNT;
      else process.env.BILLING_BANK_ACCOUNT = prevBankAcc;
    }

    const insertTx = db.prepare(`
      INSERT INTO billing_transactions (id, workspace_id, term, amount, days, transfer_code, note, actor, created_at, bank_reference)
      VALUES (?, ?, '1m', 99000, 30, ?, '', 'Admin', ?, ?)
    `);
    const baseTs = Date.now();
    for (let i = 0; i < 125; i++) {
      insertTx.run(`tx_bulk_${i}`, wsId, `BULK-${i}`, new Date(baseTs + i * 1000).toISOString(), `REF-BULK-${i}`);
    }
    const csvRes = await fetch(`${baseUrl}/api/admin/export/transactions.csv`, { headers: { Cookie: adminCookie } });
    assert.equal(csvRes.status, 200);
    const csvLines = (await csvRes.text()).trim().split(/\r?\n/);
    assert.ok(csvLines.length - 1 >= 125, `Expected >= 125 CSV rows, got ${csvLines.length - 1}`);

    for (const directHtml of ['/admin.html', '/review.html']) {
      const hRes = await fetch(`${baseUrl}${directHtml}`);
      assert.equal(hRes.status, 200);
      assert.ok((hRes.headers.get('x-robots-tag') || '').includes('noindex'));
    }

    const missingFkIdx = db.prepare<{ cnt: number }>(`
      SELECT COUNT(*) AS cnt
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      WHERE c.contype = 'f'
        AND cl.relnamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND i.indisvalid
            AND (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey
            AND (i.indkey::int2[])[0] = c.conkey[1]
        )
    `).get();
    assert.equal(missingFkIdx?.cnt, 0);
    assert.throws(() => {
      db.prepare("UPDATE projects SET status = 'invalid_status' WHERE id = ?").run(sPrj.id);
    });

    const badTermRes = await reqJson(baseUrl, `/api/admin/workspaces/${wsId}/subscription`, {
      method: 'POST',
      body: JSON.stringify({ action: 'activate_pro', days: 30, term: 'invalid', bankReference: 'REF-BAD-TERM' }),
    }, adminCookie);
    assert.equal(badTermRes.status, 400);

    const probe = new StoreBase(db);
    probe._tx(() => {
      probe._tx(() => {
        db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('tx_keep', '1', '2026-12-06T00:00:00Z') ON CONFLICT (key) DO UPDATE SET value = excluded.value").run();
      });
      assert.throws(() => {
        probe._tx(() => {
          db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('tx_drop', '1', '2026-12-06T00:00:00Z') ON CONFLICT (key) DO UPDATE SET value = excluded.value").run();
          throw new Error('savepoint rollback');
        });
      });
    });
    assert.equal(db.prepare<{ value: string }>("SELECT value FROM app_settings WHERE key = 'tx_keep'").get()?.value, '1');
    assert.equal(db.prepare<{ value: string }>("SELECT value FROM app_settings WHERE key = 'tx_drop'").get(), undefined);

    const origBeginWrite = db.beginWrite.bind(db);
    db.beginWrite = () => {
      db.exec('BEGIN;');
      throw new Error('simulated lock timeout');
    };
    try {
      assert.throws(() => probe._tx(() => {}));
    } finally {
      db.beginWrite = origBeginWrite;
    }
    assert.equal(probe._tx(() => db.prepare<{ ok: number }>('SELECT 1 AS ok').get()?.ok), 1);
  } finally {
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
    await cleanup();
  }
});

function generateTotpCodeForTest(secretBase32: string, stepOffset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const bytes = bits.match(/.{8}/g);
  assert.ok(bytes);
  const secret = Buffer.from(bytes.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + stepOffset));
  const digest = crypto.createHmac('sha1', secret).update(counter).digest();
  const num = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
  return String(num % 1_000_000).padStart(6, '0');
}

test('Email OTP password recovery, anti-enumeration, cooldown, 5-attempt lockout & phone/email isolation', async () => {
  const disabledSrv = await startTestServer({ otpMailer: null });
  try {
    const ch = await reqJson<'emailOtpEnabled'>(disabledSrv.baseUrl, '/api/auth/challenge');
    assert.equal(ch.status, 200);
    assert.equal(ch.data.emailOtpEnabled, false);

    const disabledReq = await reqJson<'code'>(disabledSrv.baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0909123456' }),
    });
    assert.equal(disabledReq.status, 503);
    assert.equal(disabledReq.data.code, 'EMAIL_OTP_DISABLED');
  } finally {
    await disabledSrv.cleanup();
  }

  const sentEmails: OtpEmailMessage[] = [];
  const { baseUrl, db, cleanup } = await startTestServer({
    otpMailer: {
      async sendOtpEmail(msg) {
        sentEmails.push(msg);
      },
    },
  });
  try {
    const ch = await reqJson<'emailOtpEnabled'>(baseUrl, '/api/auth/challenge');
    assert.equal(ch.status, 200);
    assert.equal(ch.data.emailOtpEnabled, true);

    const reg = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng OTP Việt',
        phone: '0988111222',
        password: 'pass-initial',
        privacyConsent: '1',
      }),
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.workspace.current_member.has_deliverable_email, false);
    assert.equal(reg.data.workspace.current_member.totp_enabled, false);
    const cookie = reg.setCookie.split(';')[0];

    assert.equal((await reqJson(baseUrl, '/api/auth/recovery-email', {
      method: 'POST',
      body: JSON.stringify({ email: 'chu-xuong@example.com', currentPassword: 'wrong-password' }),
    }, cookie)).status, 400);
    assert.equal((await reqJson(baseUrl, '/api/auth/recovery-email', {
      method: 'POST',
      body: JSON.stringify({ email: '<victim@example.com>', currentPassword: 'pass-initial' }),
    }, cookie)).status, 400);

    const updEmail = await reqJson<'workspace'>(baseUrl, '/api/auth/recovery-email', {
      method: 'POST',
      body: JSON.stringify({ email: 'chu-xuong@example.com', currentPassword: 'pass-initial' }),
    }, cookie);
    assert.equal(updEmail.status, 200);
    assert.equal(updEmail.data.workspace.owner_email, 'chu-xuong@example.com');
    assert.equal(updEmail.data.workspace.current_member.has_deliverable_email, true);

    const unknownReset = await reqJson<'ok'>(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'khong-ton-tai@example.com' }),
    });
    assert.equal(unknownReset.status, 200);
    assert.equal(unknownReset.data.ok, true);
    assert.equal(sentEmails.length, 0);

    const dupPhoneReg = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Chiếm SĐT', phone: '+84 988 111 222', password: 'password123', privacyConsent: '1' }),
    });
    assert.equal(dupPhoneReg.status, 400);

    const otherPhoneWs = await reqJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Xưởng Hai', phone: '0966555444', password: 'password123', privacyConsent: '1' }),
    });
    assert.equal(otherPhoneWs.status, 201);
    const otherPhoneCookie = otherPhoneWs.setCookie.split(';')[0];
    assert.equal((await reqJson(baseUrl, '/api/workspace', {
      method: 'PUT',
      body: JSON.stringify({ phone: '0988111222' }),
    }, otherPhoneCookie)).status, 400);

    const demoLoginRes = await reqJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const demoCookie = demoLoginRes.setCookie.split(';')[0];
    assert.equal((await reqJson(baseUrl, '/api/auth/recovery-email', {
      method: 'POST',
      body: JSON.stringify({ email: 'demo-hack@example.com', currentPassword: 'demo1234' }),
    }, demoCookie)).status, 400);
    assert.equal((await reqJson(baseUrl, '/api/auth/totp/setup', { method: 'POST' }, demoCookie)).status, 400);

    const reqReset1 = await reqJson<'ok'>(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0988111222' }),
    });
    assert.equal(reqReset1.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'chu-xuong@example.com');
    assert.match(String(sentEmails[0].idempotencyKey || ''), /^otp-reset\/otp_/);
    const otp1 = sentEmails[0].code;
    assert.match(otp1, /^\d{6}$/);

    const reqResetCooldown = await reqJson<'ok'>(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com' }),
    });
    assert.equal(reqResetCooldown.status, 200);
    assert.equal(sentEmails.length, 1);

    const wrongOtp = otp1 === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i++) {
      const failAttempt = await reqJson(baseUrl, '/api/auth/otp/reset-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'chu-xuong@example.com', method: 'email', code: wrongOtp, newPassword: 'new-password-1' }),
      });
      assert.equal(failAttempt.status, 400, `Expected 400 on wrong OTP attempt #${i}`);
    }
    const lockedAttempt = await reqJson(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com', method: 'email', code: otp1, newPassword: 'new-password-1' }),
    });
    assert.equal(lockedAttempt.status, 400);

    db.prepare("UPDATE auth_otp_codes SET created_at = created_at - interval '120 seconds'").run();
    await reqJson(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com' }),
    });
    assert.equal(sentEmails.length, 2);
    const otp2 = sentEmails[1].code;

    const okReset = await reqJson<'ok'>(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com', method: 'email', code: otp2, newPassword: 'new-password-2' }),
    });
    assert.equal(okReset.status, 200);
    assert.equal(okReset.data.ok, true);

    assert.equal((await reqJson(baseUrl, '/api/projects', {}, cookie)).status, 401);

    const loginNew = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com', password: 'new-password-2' }),
    });
    assert.equal(loginNew.status, 200);
    const activeCookie = loginNew.setCookie.split(';')[0];

    db.prepare("UPDATE auth_otp_codes SET created_at = created_at - interval '120 seconds'").run();
    await reqJson(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong@example.com' }),
    });
    assert.equal(sentEmails.length, 3);
    const oldEmailOtp = sentEmails[2].code;
    assert.equal((await reqJson(baseUrl, '/api/auth/recovery-email', {
      method: 'POST',
      body: JSON.stringify({ email: 'chu-xuong-moi@example.com', currentPassword: 'new-password-2' }),
    }, activeCookie)).status, 200);
    assert.equal((await reqJson(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'chu-xuong-moi@example.com', method: 'email', code: oldEmailOtp, newPassword: 'hacked-password' }),
    })).status, 400);

    assert.equal((await reqJson(baseUrl, '/api/members', {
      method: 'POST',
      body: JSON.stringify({ name: 'Thợ OTP', email: 'tho.otp@example.com', password: 'staff-pass-1', role: 'staff' }),
    }, activeCookie)).status, 201);
    const staffLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'tho.otp@example.com', password: 'staff-pass-1' }),
    });
    const staffSessCookie = staffLogin.setCookie.split(';')[0];
    await reqJson(baseUrl, '/api/auth/otp/request-reset', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'tho.otp@example.com' }),
    });
    const staffOtp = sentEmails[sentEmails.length - 1].code;
    assert.equal((await reqJson(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'tho.otp@example.com', method: 'email', code: staffOtp, newPassword: 'staff-pass-2' }),
    })).status, 200);
    assert.equal((await reqJson(baseUrl, '/api/projects', {}, staffSessCookie)).status, 401);
    assert.equal((await reqJson(baseUrl, '/api/projects', {}, activeCookie)).status, 200);
  } finally {
    await cleanup();
  }
});

test('TOTP 2FA lifecycle, anti-replay, cross-IP 5-attempt account lockout & recovery codes', async () => {
  const prevTrustProxy = process.env.TRUST_PROXY;
  process.env.TRUST_PROXY = '1';
  const { baseUrl, db, cleanup } = await startTestServer();
  try {
    const reg = await reqJson<'workspace'>(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Xưởng TOTP 2FA',
        phone: '0977333444',
        password: 'totp-pass-1',
        privacyConsent: '1',
      }),
    });
    assert.equal(reg.status, 201);
    const activeCookie = reg.setCookie.split(';')[0];

    const totpSetup = await reqJson<'setupToken' | 'secret' | 'otpauthUrl'>(baseUrl, '/api/auth/totp/setup', { method: 'POST' }, activeCookie);
    assert.equal(totpSetup.status, 200);
    assert.ok(totpSetup.data.otpauthUrl.startsWith('otpauth://totp/'));

    assert.equal((await reqJson(baseUrl, '/api/auth/totp/enable', {
      method: 'POST',
      body: JSON.stringify({ setupToken: totpSetup.data.setupToken, code: generateTotpCodeForTest(totpSetup.data.secret), currentPassword: 'wrong-password' }),
    }, activeCookie)).status, 400);

    const code1 = generateTotpCodeForTest(totpSetup.data.secret);
    const totpEnable = await reqJson<'recoveryCodes' | 'workspace'>(baseUrl, '/api/auth/totp/enable', {
      method: 'POST',
      body: JSON.stringify({ setupToken: totpSetup.data.setupToken, code: code1, currentPassword: 'totp-pass-1' }),
    }, activeCookie);
    assert.equal(totpEnable.status, 200);
    assert.equal(totpEnable.data.recoveryCodes.length, 6);
    assert.equal(totpEnable.data.workspace.current_member.totp_enabled, true);
    assert.equal(totpEnable.data.workspace.current_member.recovery_remaining, 6);

    const loginStep1 = await reqJson<'requiresOtp'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-1' }),
    });
    assert.equal(loginStep1.status, 200);
    assert.equal(loginStep1.data.requiresOtp, true);
    assert.equal(loginStep1.setCookie, '');

    assert.equal((await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-1', otpCode: '000000' }),
    })).status, 403);

    const loginCode = generateTotpCodeForTest(totpSetup.data.secret, 1);
    const loginStep2 = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-1', otpCode: loginCode }),
    });
    assert.equal(loginStep2.status, 200);
    assert.ok(loginStep2.setCookie.includes('chotmau_sid='));

    const replayLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-1', otpCode: loginCode }),
    });
    assert.equal(replayLogin.status, 403);

    for (let i = 1; i <= 5; i++) {
      assert.equal((await reqJson(baseUrl, '/api/auth/otp/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${9 + i}` },
        body: JSON.stringify({ identifier: '0977333444', method: 'totp', code: '000000', newPassword: 'new-password-lock' }),
      })).status, 400);
    }
    const lockedTotpLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.99' },
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-1', otpCode: generateTotpCodeForTest(totpSetup.data.secret, 2) }),
    });
    assert.equal(lockedTotpLogin.status, 429);
    db.prepare('UPDATE member_totp SET failed_attempts = 0, locked_until = NULL').run();

    const recReset = await reqJson<'ok'>(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        identifier: '0977333444',
        method: 'totp',
        code: totpEnable.data.recoveryCodes[0],
        newPassword: 'totp-pass-2',
      }),
    });
    assert.equal(recReset.status, 200);
    assert.equal((await reqJson(baseUrl, '/api/auth/otp/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        identifier: '0977333444',
        method: 'totp',
        code: totpEnable.data.recoveryCodes[0],
        newPassword: 'totp-pass-3',
      }),
    })).status, 400);

    const loginRec = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-2', otpCode: totpEnable.data.recoveryCodes[1] }),
    });
    assert.equal(loginRec.status, 200);
    assert.equal(loginRec.data.workspace.current_member.recovery_remaining, 4);
    const finalCookie = loginRec.setCookie.split(';')[0];

    assert.equal((await reqJson(baseUrl, '/api/auth/totp/disable', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: 'wrong-password', code: totpEnable.data.recoveryCodes[2] }),
    }, finalCookie)).status, 400);

    const disableTotp = await reqJson<'workspace'>(baseUrl, '/api/auth/totp/disable', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: 'totp-pass-2', code: totpEnable.data.recoveryCodes[2] }),
    }, finalCookie);
    assert.equal(disableTotp.status, 200);
    assert.equal(disableTotp.data.workspace.current_member.totp_enabled, false);

    const plainLogin = await reqJson<'workspace'>(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '0977333444', password: 'totp-pass-2' }),
    });
    assert.equal(plainLogin.status, 200);
    assert.ok(plainLogin.setCookie.includes('chotmau_sid='));

    const missingFk = db.prepare<{ cnt: number }>(`
      SELECT COUNT(*) AS cnt FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid
      WHERE c.contype = 'f' AND cl.relnamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indisvalid
            AND (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey AND (i.indkey::int2[])[0] = c.conkey[1]
        )
    `).get();
    assert.equal(missingFk?.cnt, 0);
  } finally {
    await cleanup();
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
  }
});

test('Resend liveOtpMailer supports templates, Idempotency-Key, 429/5xx retry-after backoff, and no retry on 4xx', async () => {
  const requests: { headers: http.IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
  const responses: { status: number; headers?: Record<string, string>; body: string }[] = [];

  const mockSrv = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      assert.equal(req.url, '/emails');
      assert.equal(req.method, 'POST');
      requests.push({
        headers: req.headers,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
      });
      const next = responses.shift() || { status: 500, body: '{"message":"empty queue"}' };
      res.writeHead(next.status, { 'Content-Type': 'application/json', ...(next.headers || {}) });
      res.end(next.body);
    });
  });

  await new Promise<void>((resolve) => mockSrv.listen(0, '127.0.0.1', () => resolve()));
  const addr = mockSrv.address();
  assert.ok(addr && typeof addr === 'object');
  const apiBaseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const mailer = liveOtpMailer({
      apiKey: 're_test_key',
      from: 'ChốtMẫu <no-reply@mail.chotmau.vn>',
      templateId: 'chotmau-password-reset-otp',
      apiBaseUrl,
      maxRetries: 2,
      baseDelayMs: 15,
    });
    assert.ok(mailer);

    responses.push(
      { status: 503, body: '{"message":"unavailable"}' },
      { status: 429, headers: { 'Retry-After': '0.02' }, body: '{"message":"rate_limit"}' },
      { status: 200, body: '{"id":"re_msg_1"}' }
    );

    await mailer.sendOtpEmail({
      to: 'owner@example.com',
      workspaceName: 'Xưởng Test',
      code: '123456',
      expiresMinutes: 10,
      idempotencyKey: 'otp-reset/otp_test_1',
    });

    assert.equal(requests.length, 3);
    for (const r of requests) {
      assert.equal(r.headers.authorization, 'Bearer re_test_key');
      assert.equal(r.headers['idempotency-key'], 'otp-reset/otp_test_1');
    }
    assert.equal(requests[0].body.from, 'ChốtMẫu <no-reply@mail.chotmau.vn>');
    assert.deepEqual(requests[0].body.to, ['owner@example.com']);
    assert.equal(requests[0].body.text, undefined);
    assert.equal(requests[0].body.html, undefined);
    assert.deepEqual(requests[0].body.template, {
      id: 'chotmau-password-reset-otp',
      variables: {
        WORKSPACE_NAME: 'Xưởng Test',
        OTP_CODE: '123456',
        EXPIRES_MINUTES: 10,
      },
    });

    requests.length = 0;
    responses.push({ status: 403, body: '{"name":"validation_error","message":"domain is not verified"}' });
    await assert.rejects(
      () =>
        mailer.sendOtpEmail({
          to: 'owner@example.com',
          workspaceName: 'Xưởng Test',
          code: '654321',
          expiresMinutes: 10,
          idempotencyKey: 'otp-reset/otp_test_2',
        }),
      /Resend HTTP 403/
    );
    assert.equal(requests.length, 1);

    requests.length = 0;
    const plainMailer = liveOtpMailer({
      apiKey: 're_test_key',
      from: 'ChốtMẫu <onboarding@resend.dev>',
      templateId: '',
      apiBaseUrl,
      maxRetries: 1,
      baseDelayMs: 10,
    });
    assert.ok(plainMailer);
    responses.push({ status: 200, body: '{"id":"re_msg_2"}' });
    await plainMailer.sendOtpEmail({
      to: 'owner@example.com',
      workspaceName: 'Xưởng Plain',
      code: '789012',
      expiresMinutes: 10,
      idempotencyKey: 'otp-reset/otp_test_3',
    });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.template, undefined);
    assert.match(String(requests[0].body.text || ''), /789012/);
  } finally {
    await new Promise<void>((resolve) => mockSrv.close(() => resolve()));
  }
});

test('SMTP OTP mailer handles multiline EHLO, Google App Password spaces, UTF-8/HTML escaping, and auth errors', async () => {
  const commands: string[] = [];
  let capturedMime = '';

  const smtpSrv = net.createServer((sock) => {
    let state: 'cmd' | 'data' = 'cmd';
    let buf = '';
    sock.setEncoding('utf8');
    sock.write('220 smtp.gmail.com ESMTP ready\r\n');
    sock.on('data', (chunk: string) => {
      buf += chunk;
      if (state === 'data') {
        const endIdx = buf.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          capturedMime = buf.slice(0, endIdx);
          buf = buf.slice(endIdx + 5);
          state = 'cmd';
          sock.write('250 2.0.0 OK\r\n');
        }
        return;
      }
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        commands.push(line);
        if (line.startsWith('EHLO ')) {
          sock.write('250-smtp.gmail.com\r\n250-SIZE 35882577\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (line.startsWith('AUTH PLAIN ')) {
          const decoded = Buffer.from(line.slice(11).trim(), 'base64').toString('utf8');
          if (decoded === '\0smtp-sender@example.test\0abcdefghijklmnop') {
            sock.write('235 2.7.0 Accepted\r\n');
          } else {
            sock.write('535 5.7.8 Invalid credentials\r\n');
          }
        } else if (line === 'MAIL FROM:<smtp-sender@example.test>') {
          sock.write('250 2.1.0 OK\r\n');
        } else if (line === 'RCPT TO:<smtp-recipient@example.test>') {
          sock.write('250 2.1.5 OK\r\n');
        } else if (line === 'DATA') {
          state = 'data';
          sock.write('354 Go ahead\r\n');
          break;
        } else if (line === 'QUIT') {
          sock.end('221 Bye\r\n');
        } else {
          sock.write('500 Unknown command\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => smtpSrv.listen(0, '127.0.0.1', () => resolve()));
  const addr = smtpSrv.address();
  assert.ok(addr && typeof addr === 'object');
  const smtpPort = addr.port;

  try {
    const mailer = liveOtpMailer({
      apiKey: 're_should_not_be_used',
      from: 'ChốtMẫu <smtp-sender@example.test>',
      smtpHost: 'smtp.gmail.com',
      smtpPort,
      smtpUser: 'smtp-sender@example.test',
      smtpPass: 'abcd efgh ijkl mnop',
      smtpConnectSocket: (_host, port) => net.connect({ host: '127.0.0.1', port }),
    });
    assert.ok(mailer);

    await mailer.sendOtpEmail({
      to: 'smtp-recipient@example.test',
      workspaceName: '<script>Xưởng</script>',
      code: '654321',
      expiresMinutes: 10,
    });

    assert.ok(commands.includes('MAIL FROM:<smtp-sender@example.test>'));
    assert.ok(commands.includes('RCPT TO:<smtp-recipient@example.test>'));
    assert.ok(commands.includes('DATA'));
    assert.ok(commands.includes('QUIT'));

    const b64Parts = capturedMime.split(/Content-Transfer-Encoding: base64\r\n\r\n/).slice(1).map((p) => {
      const end = p.indexOf('\r\n--');
      const raw = (end === -1 ? p : p.slice(0, end)).replace(/\r?\n/g, '');
      return Buffer.from(raw, 'base64').toString('utf8');
    });
    assert.equal(b64Parts.length, 2);
    assert.match(b64Parts[0], /654321/);
    assert.match(b64Parts[1], /654321/);
    assert.ok(b64Parts[1].includes('&lt;script&gt;Xưởng&lt;/script&gt;'));
    assert.equal(b64Parts[1].includes('<script>Xưởng</script>'), false);

    const badMailer = smtpOtpMailer({
      host: 'smtp.gmail.com',
      port: smtpPort,
      user: 'smtp-sender@example.test',
      pass: 'wrong-pass',
      connectSocket: (_host, port) => net.connect({ host: '127.0.0.1', port }),
    });
    await assert.rejects(
      () =>
        badMailer.sendOtpEmail({
          to: 'smtp-recipient@example.test',
          workspaceName: 'Xưởng Lỗi',
          code: '111222',
          expiresMinutes: 10,
        }),
      /SMTP 535/
    );
  } finally {
    await new Promise<void>((resolve) => smtpSrv.close(() => resolve()));
  }
});

test('disconnect inside a savepoint aborts the transaction, lost COMMIT response is never replayed', async (t) => {
  const { db, cleanup } = await startTestServer();
  try {
    db.exec('CREATE TABLE recovery_marker (id integer)');
    db.beginWrite();
    db.exec('SAVEPOINT inner_write');
    db.exec('INSERT INTO recovery_marker VALUES (1)');
    const pid = db.prepare<{pid: number}>('SELECT pg_backend_pid() AS pid').get()!.pid;
    execFileSync('psql', ['-X', '-w', '-Atc', 'SELECT pg_terminate_backend(' + pid + ', 3000)']);
    assert.throws(() => db.exec('RELEASE SAVEPOINT inner_write'));
    assert.throws(() => db.exec('INSERT INTO recovery_marker VALUES (2)'));
    db.exec('ROLLBACK');
    assert.deepEqual(db.prepare('SELECT id FROM recovery_marker').all(), []);

    db.beginWrite();
    db.exec('INSERT INTO recovery_marker VALUES (3)');
    const { createRequire } = await import('node:module');
    const prototype = createRequire(import.meta.url)('pg-native').prototype;
    const query = prototype.querySync;
    let commits = 0;
    const mock = t.mock.method(prototype, 'querySync', function(this: unknown, sql: string, ...args: unknown[]) {
      const result = query.call(this, sql, ...args);
      if (sql === 'COMMIT') {
        commits++;
        throw new Error('server closed the connection unexpectedly');
      }
      return result;
    });
    assert.throws(() => db.exec('COMMIT'), /server closed/);
    db.exec('ROLLBACK');
    mock.mock.restore();
    assert.equal(commits, 1);
    assert.deepEqual(db.prepare('SELECT id FROM recovery_marker').all(), [{ id: 3 }]);
  } finally {
    await cleanup();
  }
});

test('unexpected database errors return a generic 500 and keep request secrets out of logs', async (t) => {
  const { baseUrl, db, cleanup } = await startTestServer();
  try {
    const log = t.mock.method(console, 'error', () => {});
    t.mock.method(db, 'prepare', () => { throw new Error('private-db-detail'); });
    const response = await fetch(baseUrl + '/api/share/private-share-token?probe=private-query');
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.code, 'INTERNAL_ERROR');
    assert.doesNotMatch(JSON.stringify(body), /private-/);
    assert.equal(log.mock.callCount(), 1);
    assert.doesNotMatch(log.mock.calls[0].arguments.join(' '), /private-/);
  } finally {
    await cleanup();
  }
});
