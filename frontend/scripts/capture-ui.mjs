import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const label = process.env.SNAPSHOT_LABEL || 'after';
const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8018';
const output = process.env.SNAPSHOT_OUTPUT || `../docs/frontend/${label}`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const routes = {
  home: ['/', '.index-table tbody tr'],
  profile: ['/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS', '.profile-arsenal-row.is-active'],
  explorer: ['/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC&tab=locations', '.explorer-location-index'],
  compare: ['/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01', '.compare-section-index'],
  data: ['/?view=data', '.coverage-matrix-table tbody tr'],
  teams: ['/?view=teams&season=2025', '.team-table tbody tr'],
  club: ['/?view=teams&team=TOR&season=2025', '.team-summary'],
};
const results = [];
const sizes = [
  ['desktop', 1440, 950], ['mobile', 360, 800], ['tablet', 768, 1024], ['laptop', 1280, 900],
  ['dark', 1440, 950, 'dark'], ['mobile-dark', 360, 800, 'dark'], ['tablet-dark', 768, 1024, 'dark'],
];
try {
  for (const [size, width, height, theme = 'light'] of sizes) {
    if (process.env.SNAPSHOT_SIZES && !process.env.SNAPSHOT_SIZES.split(',').includes(size)) continue;
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('relay.theme', value), theme);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [name, [route, ready]] of Object.entries(routes)) {
      errors.length = 0;
      await page.goto(base + route);
      await page.locator('.status-pill--connected').waitFor({ state: 'attached' });
      await page.locator('h2:visible').first().waitFor();
      await page.locator(ready).first().waitFor();
      await page.screenshot({ path: `${output}/${name}-${size}.png`, fullPage: process.env.SNAPSHOT_VIEWPORT_ONLY !== '1', animations: 'disabled' });
      if (name === 'profile') await page.locator('.profile-trend-panel:visible, .profile-time-chart:visible').first().screenshot({ path: `${output}/trend-detail-${size}.png` });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      results.push({ name, route, size, width, height, theme, overflow, pageErrors: [...errors] });
      console.log(label, name, size, 'overflow:', overflow, 'page errors:', errors.length);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
await writeFile(`${output}/audit.json`, JSON.stringify(results, null, 2));
if (results.some(x => x.overflow || x.pageErrors.length)) process.exitCode = 1;
