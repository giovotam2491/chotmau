import { test, expect } from '@playwright/test';

const origin = process.env.CM_TEST_ORIGIN;
if (!origin || !['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) {
  throw new Error('Set CM_TEST_ORIGIN to a local disposable demo server');
}

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, baseURL: origin, viewport: { width: 428, height: 579 } });

test('load Studio on demand, filter and open an existing order', async ({ page }) => {
  const downloads: string[] = [];
  page.on('request', req => downloads.push(new URL(req.url()).pathname));
  await page.goto('/');
  await expect(page.locator('#hoi-dap ~ #demo .sample-ticket')).toBeAttached();
  await expect(page.locator('#demo a[href^="/p/demo-"]')).toHaveCount(2);
  expect(downloads).not.toContain('/dist/studio-orders.js');
  await page.locator('#btn-demo-login').click();
  const list = page.locator('#project-list');
  await expect(list.locator('button')).toHaveCount(2);
  await page.locator('#filter-tabs [data-filter="approved"]').click();
  await expect(list.locator('button')).toHaveCount(1);
  await list.getByRole('button', {name: /Trà sen Hồ Tây/i}).click();
  await expect(page.locator('#project-detail')).toContainText('Tem hộp Trà sen Hồ Tây · 100 g');
  await page.locator('#search-input').fill('không tồn tại');
  await expect(list).toContainText('Chưa có đơn nào');
  expect(downloads).toContain('/dist/studio-orders.js');
});

test('visit every proof face before signing', async ({ page }) => {
  await page.goto('/p/demo-tra-sua-may');
  const next = page.locator('#mobile-btn-approve');
  const title = 'Bảng hiệu Tiệm hoa Mộc Miên';
  await expect(page.locator('h1')).toHaveText(title);
  await expect(page.locator('#proof-context')).toContainText('Bản 2 · Mặt chính 4,5 m (1/2)');
  await expect(next).toHaveText('Xem Biển vẫy tròn (2/2)');
  await next.click();
  await expect(page.locator('#proof-context')).toContainText('Biển vẫy tròn');
  await page.getByRole('button', {name:'Kiểm tra và ký Bản 2',exact:true}).last().click();
  await expect(page.locator('#approve-ver-label')).toHaveText('Bản 2');
  const context = page.locator('#approval-context');
  await expect(context).toContainText(title);
  await expect(context).toContainText(/2 mặt/);
  await expect(context).toContainText(/góp ý/i);
  await expect(page.locator('.chk-prepress:checked')).toHaveCount(0);
});

test('open the signed tea label with its deposit details', async ({page}) => {
  await page.goto('/p/demo-tem-caphe', {waitUntil: 'domcontentloaded'});
  await expect(page.locator('.cert-box')).toContainText('Tem hộp Trà sen Hồ Tây · 100 g');
  await expect(page.locator('.cert-box')).toContainText('Bản V1');
  await expect(page.locator('#proof-context')).toContainText('Bản 1 · Tem hộp 100 g (1/1)');
  await expect(page.locator('.deposit-card')).toContainText('ĐẶT CỌC SẢN XUẤT');
  await expect(page.locator('#mobile-btn-approve')).toBeHidden();
  await expect(page.locator('#mobile-btn-comment')).toBeHidden();
});

test('the rendered 3D sign covers the panel, including both halves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#demo').getByRole('button', {name:'Xem 3D'}).click();
  const dialog = page.getByRole('dialog', {name:/Xem 3D/});
  await expect(dialog).toBeVisible();
  const panel = dialog.locator('.proof-preview-stage');
  await expect.poll(async () => {
    const png = await panel.screenshot();
    return page.evaluate(async base64 => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + base64;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error("Canvas 2D unavailable");
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const halves = [0, 0];
      for (let i = 0; i < data.length; i += 4) {
        const red = data[i], green = data[i + 1], blue = data[i + 2];
        if (red > 150 && green > 135 && blue > 100 && red >= green && red - blue > 6) {
          halves[Number((i / 4) % canvas.width >= canvas.width / 2)]++;
        }
      }
      return Math.min(...halves) / (canvas.width * canvas.height);
    }, png.toString('base64'));
  }, { timeout: 15000 }).toBeGreaterThan(0.035);
});

test('edit a project in Studio and dismiss its dialog by keyboard', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btn-demo-login').click();
  const detail = page.locator('#project-detail');
  await detail.locator('[data-detail-tab="specs"]').click();
  await expect(detail.locator('.spec-table').first()).toBeVisible();
  await page.locator('#btn-detail-more').click();
  await page.locator('#btn-edit-project').click();
  const dialog = page.locator('#modal-project-form');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#pf-title')).not.toHaveValue('');
  await dialog.locator('#pf-title').fill('Bản nháp kiểm thử');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(detail).not.toContainText('Bản nháp kiểm thử');
});

test('open and close a customer pin without saving a draft', async ({page}) => {
  await page.goto('/p/demo-tra-sua-may');
  const artwork = page.locator('#review-artwork-stage .artwork-img');
  await artwork.click({position: {x: 25, y: 25}});
  const dialog = page.locator('#modal-add-pin');
  await expect(dialog).toBeVisible();
  await dialog.locator('#pin-content').fill('Căn lại chữ ở góc bảng');
  await dialog.locator('[data-close-modal]').first().click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.ann-list')).not.toContainText('Căn lại chữ ở góc bảng');
});

test('cancel mobile pin placement and view a read-only earlier version', async ({page}) => {
  await page.goto('/p/demo-tra-sua-may');
  const comment = page.locator('#mobile-btn-comment');
  const hint = page.locator('#pin-placement-hint');
  await comment.click();
  await expect(hint).toBeVisible();
  await expect(hint).toContainText(/chạm/i);
  await hint.getByRole('button', {name: /hủy/i}).click();
  await expect(hint).toBeHidden();
  await expect(page.locator('#modal-add-pin')).toBeHidden();

  await page.locator('.version-pill').filter({hasText: 'Bản 1'}).click();
  await expect(page.locator('#btn-jump-latest')).toBeVisible();
  await expect(comment).toBeHidden();
  await expect(page.locator('#mobile-btn-approve')).toBeHidden();
  await page.locator('#review-artwork-stage .artwork-img').click({position: {x: 25, y: 25}});
  await expect(page.locator('#modal-add-pin')).toBeHidden();
  await page.locator('#btn-jump-latest').click();
  await expect(comment).toBeVisible();
});

test('retry a failed mobile comment and persist its pin on the selected face', async ({page}) => {
  const note = 'Căn lại bông hoa trên biển vẫy ' + Date.now();
  await page.goto('/p/demo-tra-sua-may');
  await page.locator('#mobile-btn-approve').click();
  const hidePins = page.getByRole('button', {name: /^Ẩn ghim/});
  if (await hidePins.isVisible()) await hidePins.click();
  await page.locator('#mobile-btn-comment').click();
  await expect(page.locator('#pin-placement-hint')).toBeVisible();
  await page.locator('#review-artwork-stage .artwork-img').click({position: {x: 30, y: 30}});
  const dialog = page.locator('#modal-add-pin');
  await dialog.locator('#pin-content').fill(note);
  await page.context().setOffline(true);
  await dialog.locator('#btn-submit-pin').click();
  await expect(dialog.locator('#pin-submit-error')).toBeVisible();
  await expect(dialog.locator('#pin-content')).toHaveValue(note);
  await page.context().setOffline(false);
  await dialog.locator('#btn-submit-pin').click();
  await expect(dialog).toBeHidden();
  const pin = page.getByRole('button', {name: new RegExp(note)});
  await expect(pin).toHaveClass(/highlighted/);
  const card = page.locator('.ann-card').filter({hasText: note});
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/highlighted/);
  await expect(card).toContainText('Biển vẫy tròn');
  await page.reload();
  await expect(page.locator('.page-tab.active')).toContainText('Mặt chính');
  await expect(card).toHaveCount(0);
  await page.locator('.page-tab').filter({hasText: 'Biển vẫy tròn'}).click();
  await expect(card).toHaveCount(1);
  await expect(pin).toBeVisible();
});

test('upload a PDF, sign the rendered proof and reopen the certificate', async ({page}) => {
  const registration = await page.request.post('/api/auth/register', {data:{
    name:'Xưởng kiểm thử PDF', email:`pdf-${Date.now()}@example.test`, password:'test-password-2026',
  }});
  expect(registration.status()).toBe(201);
  await page.goto('/');
  await page.locator('#btn-new-project').click();
  // An actual vector page exercises the bundled PDF worker under the site's CSP.
  const drawing = '0 0.5 0 rg 10 10 50 50 re f\n';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${drawing.length} >>\nstream\n${drawing}endstream`];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [i, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${i+1} 0 obj\n${object}\nendobj\n`;
  }
  const start = pdf.length;
  pdf += 'xref\n0 5\n0000000000 65535 f \n' + offsets.map(n => String(n).padStart(10,'0')+' 00000 n \n').join('');
  pdf += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  await page.locator('#pf-file').setInputFiles({name:'mau.pdf', mimeType:'application/pdf', buffer:Buffer.from(pdf)});
  await page.locator('#pf-title').fill('Phiếu kiểm thử PDF');
  await page.locator('#pf-client').fill('Khách kiểm thử');
  await page.locator('#btn-submit-pf').click();
  const link = page.locator('#ready-open-link');
  await expect(link).toHaveAttribute('href', /\/p\/.+/);
  const href = await link.getAttribute('href');
  if (!href) throw new Error('Missing proof link');
  const shareApi = href.replace('/p/', '/api/share/');
  const before = await (await page.request.get(shareApi)).json();
  const targetVersion = before.project.versions.at(-1);
  await page.goto(href);
  await page.locator('#mobile-btn-approve').click();
  await page.locator('#btn-submit-approve').click();
  await expect(page.locator('#checklist-error')).toBeVisible();
  for (const checkbox of await page.locator('.chk-prepress').all()) await checkbox.check();
  await page.locator('#apr-name').fill('Khách kiểm thử');
  await page.locator('#btn-submit-approve').click();
  await expect(page.locator('#sig-error')).toBeVisible();
  const canvas = page.locator('#sig-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Signature pad is hidden");
  await page.mouse.move(box.x + 10, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 45, {steps:6});
  await page.mouse.up();
  await page.locator('#btn-submit-approve').click();
  await expect(page.locator('img.sig-preview')).toBeVisible();
  await page.reload();
  await expect(page.locator('img.sig-preview')).toBeVisible();
  await expect(page.locator('.cert-box')).toContainText('Khách kiểm thử');
  const after = await (await page.request.get(shareApi)).json();
  expect(after.project.approved_version_id).toBe(targetVersion.id);
  expect(after.project.approval.version_id).toBe(targetVersion.id);
  await expect(page.locator('#mobile-btn-comment')).toBeHidden();
  await expect(page.locator('#mobile-btn-approve')).toBeHidden();
});
