import { expect, test } from '@playwright/test';

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, 'Uses the touch layout and bottom navigation.');
});

test('opens the installation guide from a shared link and from Ajustes', async ({ page }) => {
  await page.goto('./es/?ref=John.3.16#install');
  const guide = page.getByRole('dialog', { name: 'Instalar la aplicación' });
  await expect(guide).toBeVisible();
  await expect(guide).toContainText('Abra el menú en la barra de Chrome');
  await guide.getByRole('button', { name: 'iPhone', exact: true }).tap();
  await expect(guide).toContainText('Añadir a pantalla de inicio');
  await guide.getByRole('button', { name: 'Cerrar', exact: true }).tap();

  const nav = page.getByRole('navigation', { name: 'Navegación inferior' });
  await nav.getByRole('button', { name: 'Ajustes' }).tap();
  await expect(page.getByRole('heading', { name: 'Ajustes de lectura' })).toBeVisible();
  await page.getByRole('button', { name: 'Instalar la aplicación', exact: true }).tap();
  await expect(guide).toBeVisible();
});

test('reads the Spanish Bible and opens Original for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('./es/?ref=John.3.16');
  const nav = page.getByRole('navigation', { name: 'Navegación inferior' });
  await expect(nav).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  const manifest = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifest).toMatch(/manifest\.es\.webmanifest$/);
  const manifestResponse = await page.request.get(new URL(manifest ?? '', page.url()).href);
  expect(await manifestResponse.json()).toMatchObject({
    display: 'standalone',
    start_url: './es/',
  });

  await context.setOffline(true);
  await context.route('**/*', (route) => route.abort());
  await page.reload();
  await expect(
    page.getByRole('listitem').filter({ hasText: /de tal manera amó Dios al mundo/i }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Original' }).tap();
  await expect(page.getByRole('heading', { name: /Juan 3:16/ })).toBeVisible();
  await expect(page.getByText('Griego · LTR')).toBeVisible();
  await expect(page.getByText(/Lemas STEPBible/).first()).toBeVisible();

  await page.goto('./es/');
  await expect(nav).toBeVisible();
  await nav.getByRole('button', { name: 'Notas' }).tap();
  await expect(page.getByRole('heading', { name: 'Notas y Glosario' })).toBeVisible();
});
