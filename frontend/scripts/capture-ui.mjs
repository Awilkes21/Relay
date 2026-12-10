import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const label = process.env.SNAPSHOT_LABEL || 'after';
const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8018';
const output = `../docs/frontend/${label}`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const routes = {
  home: '/',
  profile: '/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS',
  explorer: '/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC',
  compare: '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01',
  data: '/?view=data',
};
try {
  for (const [size, width] of [['desktop', 1440], ['mobile', 390], ['tablet', 768], ['laptop', 1280], ['dark', 1440]]) {
    if (process.env.SNAPSHOT_SIZES && !process.env.SNAPSHOT_SIZES.split(',').includes(size)) continue;
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    if (size === 'dark') await page.addInitScript(() => localStorage.setItem('relay.theme', 'dark'));
    page.on('pageerror', (error) => console.log('PAGE ERROR', error.message));
    for (const [name, route] of Object.entries(routes)) {
      await page.goto(base + route);
      await page.locator('.status-pill--connected').waitFor({ state: 'attached' });
      await page.locator('h2:visible').first().waitFor();
      if (name === 'profile') await page.locator('.profile-arsenal-row').first().waitFor();
      if (name === 'explorer') await page.locator('.collapsed-search-bar').waitFor();
      if (name === 'compare') await page.locator('.compare-result-header').waitFor();
      await page.screenshot({ path: `${output}/${name}-${size}.png`, fullPage: true });
      if (name === 'profile') await page.locator('.profile-trend-panel:visible, .profile-time-chart:visible').first().screenshot({ path: `${output}/trend-detail-${size}.png` });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      console.log(label, name, size, 'overflow:', overflow);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
