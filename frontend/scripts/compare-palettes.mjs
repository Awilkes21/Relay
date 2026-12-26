import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8041';
const output = process.env.PALETTE_OUTPUT || 'test-results/palette-audit';
const colors = { light: {}, dark: {} };
const css = await readFile(new URL('palettes.css', import.meta.url), 'utf8');
const routes = {
  profile: ['/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS', '.profile-arsenal-row.is-active'],
  home: ['/', '.index-table tbody tr'],
  comparison: ['/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01', '.ledger-rates-table'],
  explorer: ['/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC&tab=locations', '.map-scope'],
  team: ['/?view=teams&team=TOR&season=2025', '.team-summary'],
  coverage: ['/?view=data', '.coverage-matrix-table tbody tr'],
};
const sizes = { desktop: { width: 1280, height: 920 }, phone: { width: 390, height: 844 } };
const palettes = ['track', ...new Set(Array.from(css.matchAll(/data-palette="(\w+)"/g), match => match[1]))];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [size, viewport] of Object.entries(sizes)) {
    for (const mode of ['light', 'dark']) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(value => localStorage.setItem('relay.theme', value), mode);
      for (const [view, [path, ready]] of Object.entries(routes)) {
        await page.goto(base + path);
        await page.locator(ready).first().waitFor();
        await page.addStyleTag({ content: css });
        await page.evaluate(() => document.fonts.ready);
        for (const palette of palettes) {
          await page.evaluate(name => { document.documentElement.dataset.palette = name; }, palette);
          colors[mode][palette] ??= await page.evaluate(() => {
            const style = getComputedStyle(document.documentElement);
            return ['masthead', 'mark', 'primary', 'primary-soft', 'info', 'data']
              .map(key => style.getPropertyValue('--relay-' + key).trim());
          });
          const file = [view, size, mode, palette].join('-') + '.png';
          await page.screenshot({ path: join(output, file), animations: 'disabled' });
          if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(file + ' overflows');
        }
      }
      await page.close();
      if (errors.length) throw new Error(errors.join('\n'));
      console.log(size, mode, palettes.length * Object.keys(routes).length, 'captures');
    }
  }
  const html = await readFile(new URL('palette-review.html', import.meta.url), 'utf8');
  await writeFile(join(output, 'index.html'), html.replace('/* palette-data */ {}', JSON.stringify(colors)));
} finally {
  await browser.close();
}
