import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const profile = '/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS';
const explorer = '/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC';
const compare = '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01';

test('demo profile opens directly and preserves splitter through reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pitcher Profile Kevin Gausman' }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await expect(page).toHaveURL(/pitch_type=FS/);
  await page.reload();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('Ask Relay executes the question without a second apply action', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'What do you want to see?' }).fill('Kevin Gausman splitter profile');
  await page.getByRole('button', { name: 'Ask Relay', exact: true }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('generic curveball profile resolves to the available knuckle curve', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Dylan+Cease&season=2025&pitch_type=CU%2CKC');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Knuckle Curve');
  await expect(page).toHaveURL(/pitch_type=KC/);
});

test('season changes keep an existing pitch and trend expansion closes', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('button', { name: '2024', exact: true }).click();
  await expect(page.locator('.profile-hero h3')).toContainText('2024');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('button', { name: 'Expand Velocity trend chart' }).click();
  await expect(page.locator('.profile-trend-panel--large')).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Velocity trend chart' }).click();
  await expect(page.locator('.profile-trend-panel--large')).toHaveCount(0);
});

test('browser Back and Forward restore data, not just filters', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('button', { name: 'Open Explorer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
});

test('empty results suggest a valid season and recover on click', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_name=Dylan+Cease&season=2030');
  await expect(page.getByText('Try this instead', { exact: true })).toBeVisible();
  await page.locator('.suggestion-card').filter({ hasText: /Use 202/ }).first().click();
  await expect(page.locator('.collapsed-search-bar')).toBeVisible();
  await expect(page.locator('.no-results-suggestions')).toHaveCount(0);
});

test('search results export all matching pitches as CSV', async ({ page }) => {
  await page.goto(explorer);
  await expect(page.locator('.collapsed-search-bar')).toBeVisible();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export All CSV' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('relay-pitches.csv');
  expect(await download.failure()).toBeNull();
});

test('comparison autoloads heatmaps and saved comparisons run immediately', async ({ page }) => {
  await page.goto(compare);
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await expect(page.getByText('Run a comparison to see location deltas', { exact: true })).toHaveCount(0);
  await page.getByPlaceholder('Name this comparison').fill('Skubal season check');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  const response = page.waitForResponse((response) => response.url().includes('/compare') && response.request().method() === 'GET');
  await page.getByRole('button', { name: 'Skubal season check', exact: true }).click();
  expect((await response).ok()).toBeTruthy();
  await expect(page.locator('.compare-result-header')).toBeVisible();
});

test('combobox supports keyboard search and selection', async ({ page }) => {
  await page.goto('/?view=profile');
  const field = page.getByRole('combobox');
  await field.fill('Gau');
  await field.press('ArrowDown');
  await field.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Kevin Gausman');
  await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
});

test('only active analytics view mounts and theme persists', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.locator('.profile-arsenal-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('invalid stored data does not prevent the workspace from loading', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('relay.recentQueries', '{"unexpected":true}');
    localStorage.setItem('relay.savedQueries', '[null, {"id":1}]');
    localStorage.setItem('relay.savedComparisons', '{}');
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ask Relay' })).toBeVisible();
  await expect(page.locator('.status-pill--connected')).toBeAttached();
});

test('trend keyboard navigation changes readout and heatmap canvas is painted', async ({ page }) => {
  await page.goto(profile);
  const trend = page.locator('.profile-trend-chart').first();
  await trend.focus();
  await trend.press('Home');
  await expect(page.locator('.profile-trend-stat').first()).toContainText('Mar 28, 2025');
  await trend.press('End');
  await expect(page.locator('.profile-trend-stat').first()).toContainText('Sep 28, 2025');
  await page.goto(explorer);
  await expect(page.locator('.collapsed-search-bar')).toBeVisible();
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const colors = await canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext('2d')!;
    const pixels = context.getImageData(0, 0, element.width, element.height).data;
    const unique = new Set<number>();
    for (let index = 0; index < pixels.length; index += 64) unique.add(pixels[index] * 65536 + pixels[index + 1] * 256 + pixels[index + 2]);
    return unique.size;
  });
  expect(colors).toBeGreaterThan(20);
  const heatmap = page.getByRole('img', { name: 'Pitch location heatmap', exact: true });
  await heatmap.focus();
  await heatmap.press('Enter');
  await expect(page.locator('.heatmap-selection-panel')).toBeVisible();
  await heatmap.press('Escape');
  await expect(page.locator('.heatmap-selection-panel')).toHaveCount(0);
});

for (const width of [360, 768, 1280]) {
  test(`all pages fit ${width}px and report no JavaScript errors`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const route of ['/', profile, explorer, compare, '/?view=data']) {
      await page.goto(route);
      await expect(page.locator('.status-pill--connected')).toBeAttached();
      await expect(page.locator('h2:visible').first()).toBeVisible();
      if (route === profile) await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
      if (route === explorer) await expect(page.locator('.collapsed-search-bar')).toBeVisible();
      if (route === compare) await expect(page.locator('.compare-result-header')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

for (const theme of ['light', 'dark']) {
  test(`primary pages meet automated accessibility checks in ${theme} mode`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('relay.theme', theme), theme);
    for (const route of ['/', profile, explorer, compare, '/?view=data']) {
      await page.goto(route);
      await expect(page.locator('h2:visible').first()).toBeVisible();
      if (route === profile) await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
      if (route === explorer) await expect(page.locator('.collapsed-search-bar')).toBeVisible();
      if (route === compare) await expect(page.locator('.compare-result-header')).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})));
      });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((item) => ({ id: item.id, nodes: item.nodes.slice(0, 3).map((node) => node.target), count: item.nodes.length })), route).toEqual([]);
    }
  });
}
