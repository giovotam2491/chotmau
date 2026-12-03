import { test, expect } from '@playwright/test';

const origin = process.env.CM_TEST_ORIGIN;
if (!origin || !['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) {
  throw new Error('Set CM_TEST_ORIGIN to a local disposable demo server');
}

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, baseURL: origin, viewport: { width: 428, height: 579 } });

test('load Studio on demand, filter and open an existing order', async ({ page }) => {
  const downloads = [];
  page.on('request', req => downloads.push(new URL(req.url()).pathname));
  await page.goto('/');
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
