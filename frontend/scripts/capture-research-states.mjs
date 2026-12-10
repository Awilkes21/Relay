import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const output = '../docs/frontend/research-states';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8018';
try {
  for (const [size, width] of [['desktop', 1440], ['mobile', 390]]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    await page.goto(base + '/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS');
    await page.locator('.profile-arsenal-row').first().waitFor();
    for (const name of ['Shape', 'Outcomes', 'Tracking']) {
      await page.getByRole('tab', { name, exact: true }).click();
      await page.getByRole('tabpanel', { name, exact: true }).screenshot({ path: `${output}/profile-${name.toLowerCase()}-${size}.png` });
    }
    await page.goto(base + '/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC');
    await page.getByRole('table', { name: 'Pitch results', exact: true }).waitFor();
    await page.getByRole('region', { name: 'Pitch research results', exact: true }).screenshot({ path: `${output}/table-${size}.png` });
    await page.locator('.column-picker summary').click();
    await page.locator('.column-picker-menu').screenshot({ path: `${output}/columns-${size}.png` });
    await page.close();
  }
} finally { await browser.close(); }
