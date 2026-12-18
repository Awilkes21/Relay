import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8040';
const output = process.env.ZOOM_OUTPUT || 'test-results/browser-zoom';
const gausman = 'pitcher_id=592332&season=2025&pitch_type=FS';
const routes = {
  home: ['/', '.index-table tbody tr'],
  profile: [`/?view=profile&${gausman}`, '.profile-arsenal-row.is-active'],
  log: [`/?view=explorer&${gausman}&tab=log`, '.research-table:visible tbody tr'],
  locations: [`/?view=explorer&${gausman}&tab=locations&panel=strike_zone`, '.strike-zone-chart'],
  compare: ['/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01', '.compare-section-index'],
  data: ['/?view=data', '.coverage-matrix-table tbody tr'],
  teams: ['/?view=teams&season=2025', '.team-table tbody tr'],
  club: ['/?view=teams&team=TOR&season=2025', '.team-summary'],
};

await mkdir(output, { recursive: true });
const context = await chromium.launchPersistentContext('', {
  channel: 'chrome', viewport: null, reducedMotion: 'reduce', args: ['--window-size=1440,1000'],
});
const results = [];
try {
  const page = context.pages()[0];
  await page.goto('chrome://settings/appearance');
  await page.getByRole('combobox', { name: 'Page zoom' }).selectOption({ label: '200%' });
  const cdp = await context.newCDPSession(page);
  const capture = async (name) => {
    const { data } = await cdp.send('Page.captureScreenshot', { captureBeyondViewport: false });
    await writeFile(`${output}/${name}.png`, Buffer.from(data, 'base64'));
  };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  for (const theme of ['light', 'dark']) {
    await page.goto(base);
    await page.evaluate(value => localStorage.setItem('relay.theme', value), theme);
    for (const [view, [path, ready]] of Object.entries(routes)) {
      errors.length = 0;
      await page.goto(base + path);
      await page.locator(ready).first().waitFor();
      const geometry = await page.evaluate(() => ({
        ratio: devicePixelRatio, width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      }));
      assert.ok(geometry.width >= 600 && geometry.width <= 768, '200% zoom should halve the desktop viewport');
      assert.equal(geometry.scrollWidth, geometry.width, `${view} spills outside the page at 200%`);
      assert.deepEqual(errors, []);
      await capture(`${view}-${theme}`);
      results.push({ theme, view, ...geometry });

      if (view === 'locations') {
        await page.getByRole('link', { name: 'Open Pitcher Profile' }).click();
        await page.locator('.profile-arsenal-row.is-active').waitFor();
        await page.goBack();
        await page.waitForFunction(() => document.activeElement?.id === 'relay-strike-zone');
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.closest('#relay-strike-zone')?.id), 'relay-strike-zone');
        await capture(`location-back-${theme}`);
      }

      if (view === 'log') {
        await page.getByLabel('Pitch table columns').selectOption('all');
        const headers = page.getByRole('table', { name: 'Pitch results' }).getByRole('columnheader').getByRole('button');
        const count = await headers.count();
        assert.equal(count, 18);
        await headers.first().focus();
        const inspect = async (index) => {
          const header = headers.nth(index);
          const visible = await header.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el === document.activeElement && [rect.left + 1, rect.right - 1].every(x =>
              el.contains(document.elementFromPoint(x, rect.top + rect.height / 2)));
          });
          assert.ok(visible, `Sort control is obscured: ${await header.innerText()}`);
        };
        for (let index = 1; index < count; index++) {
          await page.keyboard.press('Tab');
          await inspect(index);
        }
        for (let index = count - 2; index >= 0; index--) {
          await page.keyboard.press('Shift+Tab');
          await inspect(index);
          if (index === 12) await capture(`log-keyboard-${theme}`);
        }
      }
    }
  }
} finally {
  await context.close();
}

await writeFile(`${output}/audit.json`, JSON.stringify(results, null, 2));
console.log(`Verified ${results.length} view/theme combinations and Pitch Log keyboard focus at Chrome 200% zoom.`);
