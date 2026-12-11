import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8020';
const out = '../docs/frontend/cleanup/states';
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome', timeout:15000});
try {
  const page = await browser.newPage({viewport:{width:1100,height:800}, reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  // Delay the real response to inspect loading without manufacturing any stats.
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const timeout = setTimeout(release, 8000);
  await page.route('**/pitches/profile/**', async route => { await gate; await route.continue(); });
  try {
    await page.goto(base + '/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS');
    await page.locator('.skeleton-panel:visible').first().waitFor();
    await page.screenshot({path:out+'/loading.png'});
  } finally { clearTimeout(timeout); release(); }
  await page.locator('.profile-arsenal-row.is-active').waitFor();
  await page.goto(base + '/?view=explorer&pitcher_name=Dylan+Cease&season=2030');
  await page.locator('.suggestion-card').first().waitFor();
  await page.locator('.no-results-suggestions').scrollIntoViewIfNeeded();
  await page.screenshot({path:out+'/empty.png'});
  await page.locator('.suggestion-card').filter({hasText:/Use 202/}).first().click();
  await page.locator('.collapsed-search-bar').waitFor();
  await page.getByRole('button',{name:'Edit Search'}).click();
  await page.screenshot({path:out+'/filters.png'});
  await page.goto(base + '/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC');
  const canvas = page.locator('.heatmap-canvas');
  await canvas.scrollIntoViewIfNeeded();
  await page.locator('.chart-panel:has(.heatmap-canvas)').screenshot({path:out+'/density.png'});
  await page.goto(base + '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01');
  await page.locator('.delta-heatmap-canvas').scrollIntoViewIfNeeded();
  await page.locator('.delta-heatmap-panel').screenshot({path:out+'/location-change.png'});
} finally { await browser.close(); }
