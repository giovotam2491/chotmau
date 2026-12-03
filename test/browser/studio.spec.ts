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
  for (const selector of ['.hero-light-band', '#hero-prepress-canvas', '#hero-toggle-3d', '#hero-3d-wrap', '#hero-toggle-pins', '#scroll-cmyk-progress']) {
    await expect(page.locator(selector).first()).toBeAttached();
  }
  expect(downloads).not.toContain('/dist/studio-orders.js');
  await page.locator('#btn-demo-login').click();
  const list = page.locator('#project-list');
  await expect(list.locator('button')).toHaveCount(2);
  await page.locator('#filter-tabs [data-filter="approved"]').click();
  await expect(list.locator('button')).toHaveCount(1);
  await list.getByRole('button', {name: /cà phê/i}).click();
  await expect(page.locator('#project-detail')).toContainText('cà phê');
  await page.locator('#search-input').fill('không tồn tại');
  await expect(list).toContainText('Chưa có đơn nào');
  expect(downloads).toContain('/dist/studio-orders.js');
});

test('visit every proof face before signing', async ({ page }) => {
  await page.goto('/p/demo-tra-sua-may');
  await page.getByRole('button', {name:'Xem mặt còn lại',exact:true}).last().click();
  await page.getByRole('button', {name:'Kiểm tra và ký Bản 2',exact:true}).last().click();
  await expect(page.locator('#approve-ver-label')).toHaveText('Bản 2');
  await expect(page.locator('.chk-prepress:checked')).toHaveCount(0);
});

test('the rendered 3D sign covers the panel, including both halves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#hero-toggle-3d').click();
  await expect(page.locator('#hero-toggle-3d')).toHaveAttribute('aria-pressed', 'true');
  const panel = page.locator('#hero-3d-wrap canvas').first();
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
        if (green > 40 && green > red * 1.8 && Math.abs(green - blue) < 20) {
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
});
