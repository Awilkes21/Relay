import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';

const root = '../docs/frontend/cleanup';
const base = process.env.RELAY_TEST_URL || 'http://127.0.0.1:8020';
const shared = `
:root {--relay-accent:var(--relay-primary);--relay-link:var(--relay-primary);--relay-focus:var(--relay-info);--relay-hover:var(--relay-surface-tint);--relay-selected:var(--relay-primary-soft);--relay-disabled:var(--relay-border);--relay-table-head:var(--relay-surface-soft);--relay-secondary:var(--relay-text);--relay-heat-low:#dae8ee;--relay-heat-mid:#74acb7;--relay-heat-high:#185366;--relay-delta-low:#426ca5;--relay-delta-high:#bf6745;--relay-percentile-low:var(--relay-delta-low);--relay-percentile-high:var(--relay-delta-high);}
.brand-rule {color:var(--relay-brand)} .view-tabs {border-color:var(--relay-border)}
.search-button:not(:disabled), .profile-season-button.is-active {background:var(--relay-primary);}
.view-tab.is-active {border-color:var(--relay-brand)}
.app-header {border-top:3px solid var(--relay-brand)}
`;
const routes = {
  index: ['/', '.index-table tbody th'],
  arsenal: ['/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS', '.profile-arsenal-row.is-active'],
  comparison: ['/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01', '.compare-result-header'],
};
const browser = await chromium.launch({ channel: 'chrome', timeout: 15000 });
try {
  for (const name of ['press-cobalt', 'alloy-amber', 'scorebook-oxblood']) {
    const css = await readFile(root + '/palettes/' + name + '.css', 'utf8');
    const output = (process.env.PALETTE_OUTPUT || root + '/trials') + '/' + name;
    await mkdir(output, { recursive: true });
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
      await page.addInitScript(t => localStorage.setItem('relay.theme', t), theme);
      for (const [view, [path, ready]] of Object.entries(routes)) {
        await page.goto(base + path, {timeout:15000});
        await page.locator(ready).first().waitFor({timeout:15000});
        await page.addStyleTag({content:css + shared});
        await page.screenshot({path:output + '/' + view + '-' + theme + '.png', animations:'disabled'});
      }
      await page.close();
    }
  }
} finally { await browser.close(); }
