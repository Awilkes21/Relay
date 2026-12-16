import { test, expect, type Page } from '@playwright/test';

const compare = '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01';
const matchup = compare.replace('a_start=2024-04-01&a_end=2024-06-01', 'a_start=2025-04-01&a_end=2025-09-01') + '&b_pitcher_id=592332';

test('a phone can jump straight to collapsed comparison tables with keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare);
  const summary = page.locator('.compare-context tbody');
  await expect(summary.locator('td').filter({ hasText: /pts/ }).first()).toHaveCSS('white-space', 'nowrap');
  const index = page.getByRole('group', { name: 'Jump to comparison section' });
  await index.getByRole('button', { name: 'Period tables' }).click();
  const periodHeader = page.getByRole('group', { name: 'Period tables', exact: true });
  await expect(periodHeader).toBeFocused();
  await expect(periodHeader.getByRole('button', { name: 'Collapse period tables' })).toHaveAttribute('aria-expanded', 'true');
  await index.getByRole('button', { name: 'Heatmaps' }).click();
  const maps = page.getByRole('group', { name: 'Period Heatmaps', exact: true });
  await expect(maps).toBeFocused();
  await expect(maps.getByRole('button', { name: 'Collapse period heatmaps' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('img', { name: 'Pitch location heatmap', exact: true }).first()).toBeVisible();
});

test('movement comparison has one plot stop and keeps the detail inset off the main plot', async ({ page }) => {
  await page.goto(compare);
  const chart = page.getByRole('img', { name: 'Pitch movement comparison chart' });
  const readout = page.locator('.movement-keyboard-readout');
  await chart.focus();
  await expect(readout).not.toBeEmpty();
  const first = await readout.textContent();
  await chart.press('ArrowRight');
  await expect(readout).not.toHaveText(first!);
  await expect(chart.locator('[tabindex]')).toHaveCount(0);
  await chart.press('Enter');
  await expect(readout).toContainText('Selected.');
  await expect(chart.locator('.compare-movement-inset')).toHaveCount(0);
  await expect(page.locator('.movement-selected-inset')).toBeVisible();
  await chart.press('Escape');
  await expect(page.locator('.movement-selected-inset')).toHaveCount(0);
});

test('location delta bins support keyboard inspection without covering the plot', async ({ page }) => {
  await page.goto(compare);
  const plot = page.getByRole('img', { name: 'Comparison pitch location delta heatmap' });
  const panel = page.locator('.delta-heatmap-panel');
  await plot.focus();
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText('Location 1 of');
  await plot.press('ArrowRight');
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText('Location 2 of');
  await expect(panel.locator('.scatter-readout')).toContainText(/Period 1.*Period 2.*Change/);
  await expect(plot.locator('.scatter-inspection-ring')).toHaveCount(1);
});

test('location delta does not compare a located sample with an unmeasurable period', async ({ page }) => {
  await page.route('**/compare/pitcher?*', async route => {
    const response = await route.fetch();
    const comparison = await response.json();
    comparison.chart_data.heatmaps.period_b = { ...comparison.chart_data.heatmaps.period_b, total_count: 0, cells: [] };
    await route.fulfill({ response, json: comparison });
  });
  await page.goto(compare);
  const panel = page.locator('.delta-heatmap-panel');
  await expect(panel.getByRole('status')).toContainText('Period 2 has none');
  await expect(panel.locator('canvas')).toHaveCount(0);
});

async function editComparison(page: Page) {
  await page.goto(compare);
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
}

test('presets stay within the chosen season and use adjacent UTC date ranges', async ({ page }) => {
  await editComparison(page);
  await page.getByLabel('Preset season').selectOption('2025');
  const dates = async () => Promise.all(['a_start', 'a_end', 'b_start', 'b_end'].map(async key => {
    const date = await page.locator('input[name=' + key + ']').inputValue();
    expect(date).toMatch(/^2025-/);
    return Date.parse(date) / 86400000;
  }));
  await page.getByRole('button', { name: 'First vs second half of date range' }).click();
  await expect(page.locator('.compare-period-preview')).toContainText('2025');
  const [start, mid, next, end] = await dates();
  expect(next - mid).toBe(1);
  expect(Math.abs((mid - start) - (end - next))).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Previous 30 vs Last 30' }).click();
  expect(await dates()).toEqual([end - 59, end - 30, end - 29, end]);
});

test('shared-season matchup agrees with profiles, loads both maps and survives reload', async ({ page, request }) => {
  await editComparison(page);
  await page.getByLabel('Compare against').selectOption('592332');
  await page.getByLabel('Shared season').selectOption('2025');
  await page.getByRole('button', { name: 'Use full season' }).click();
  const response = page.waitForResponse(r => r.url().includes('/compare/pitcher?') && r.url().includes('b_pitcher_id=592332'));
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  const result = await (await response).json();
  expect(result.period_b.pitcher_id).toBe(592332);
  for (const [period, id] of [['period_a', 669373], ['period_b', 592332]] as const) {
    const profile = await (await request.get('/pitches/profile/summary?pitcher_id=' + id + '&season=2025')).json();
    const { metrics, start, end } = result[period];
    expect(metrics.pitch_count).toBe(profile.pitch_count);
    for (const key of ['strike_rate', 'whiff_rate', 'zone_rate']) {
      expect(metrics[key]).toBeCloseTo(profile.metrics[key], 8);
    }
    const map = await (await request.get('/pitches/heatmap?pitcher_id=' + id + '&start_date=' + start + '&end_date=' + end)).json();
    expect(result.chart_data.heatmaps[period].total_count).toBe(map.total_count);
  }
  await expect(page).toHaveURL(/b_pitcher_id=592332/);
  await page.reload();
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await expect(page.locator('.compare-context')).toContainText('Tarik Skubal');
  await expect(page.locator('.compare-context')).not.toContainText(/rose|fell|Splitter usage/);
});

test('Ask resolves both names and opens the matchup directly', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Skubal vs Gausman 2025');
  await input.press('Enter');
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await expect(page).toHaveURL(/b_pitcher_id=592332/);
});

test('splitter velocity uses the 2025 league reference, not the demo pool', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS');
  await expect(page.locator('.profile-arsenal-row.is-active .velocity-rank')).toHaveText(/^\d+ \(n=146\)$/);
  await page.getByRole('button', { name: 'Sort by MLB velo percentile' }).click();
  await expect(page.locator('.velocity-rank').last()).toHaveText('-');
});

test('a missing season is explained and never silently replaced', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Gerrit+Cole&season=2025');
  await expect(page.locator('.error-banner')).toContainText('No cached games for Gerrit Cole in 2025');
  await expect(page.locator('.profile-season-button', { hasText: '2025' })).toHaveCount(0);
  await page.locator('.profile-season-button', { hasText: '2024' }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toBeVisible();
  await expect(page).toHaveURL(/season=2024/);
});

test('outdated links never substitute a different pitcher by name', async ({ page }) => {
  for (const view of ['profile', 'explorer', 'compare']) {
    await page.goto('/?view=' + view + '&pitcher_id=1&pitcher_name=Kevin+Gausman');
    await expect(page.locator('.error-banner')).toContainText('The pitcher in this link is not in the current cache');
    await expect(page).toHaveURL(/pitcher_id=1(?:&|$)/);
  }
  await page.goto(matchup.replace('b_pitcher_id=592332', 'b_pitcher_id=1'));
  await expect(page.locator('.error-banner')).toContainText('The second pitcher in this link is not in the current cache');
});

test('opening an indexed player below the fold resets scroll and transfers focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 680 });
  await page.goto('/');
  const explore = page.getByRole('button', { name: 'Explore Zack Wheeler' });
  await explore.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await explore.click();
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
  await expect(page.locator('#workspace-content')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('saved matchups open from a blank workspace with their mode and can be removed', async ({ page }) => {
  await page.goto(matchup + '&mode=whiffs');
  await page.locator('.matchup-save summary').click();
  const name = page.getByRole('textbox', { name: 'Comparison name' });
  await name.fill('Lefty vs righty');
  await name.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Comparison saved.' })).toBeVisible();

  await page.goto('/?view=compare');
  await expect(page.locator('.compare-result-header')).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  const requested = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher' && r.ok());
  await page.getByRole('button', { name: 'Lefty vs righty', exact: true }).click();
  const response = await (await requested).json();
  expect(response.chart_data.heatmap_mode).toBe('whiffs');
  expect(response.period_b.pitcher_id).toBe(592332);
  await expect(page).toHaveURL(/mode=whiffs/);
  await page.getByRole('button', { name: 'Open Kevin Gausman profile' }).click();
  await expect(page.locator('.profile-hero h3')).toHaveText('Kevin Gausman | 2025');
  await page.goBack();
  await expect(page).toHaveURL(/mode=whiffs/);
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  await page.getByRole('button', { name: 'Remove Lefty vs righty' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comparison removed.' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand saved comparisons' })).toHaveCount(0);
});

test('swapping a matchup reverses the deltas and keeps dates attached to each pitcher', async ({ page }) => {
  const loaded = () => page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher' && r.ok());
  const initial = loaded();
  await page.goto(matchup);
  const original = await (await initial).json();
  const swappedResponse = loaded();
  await page.getByRole('button', { name: 'Swap comparison sides' }).click();
  const swapped = await (await swappedResponse).json();
  expect(swapped.pitcher_id).toBe(original.period_b.pitcher_id);
  expect(swapped.period_b.pitcher_id).toBe(original.pitcher_id);
  expect(swapped.period_a.end).toBe(original.period_b.end);
  expect(swapped.period_b.end).toBe(original.period_a.end);
  expect(swapped.deltas.strike_rate).toBeCloseTo(-original.deltas.strike_rate, 8);
  await expect(page.locator('.matchup-side--a')).toContainText('Kevin Gausman');
  await expect(page.locator('.matchup-side--b')).toContainText('Tarik Skubal');
});

test('one empty sample explains what is missing and recovers without resetting dates', async ({ page }) => {
  await page.goto(compare + '&b_pitcher_id=592332&pitch_type=CH');
  const note = page.locator('.compare-empty-note');
  await expect(note).toContainText('No matching pitches in Kevin Gausman');
  await expect(page.locator('#relay-delta-heatmap')).toHaveCount(0);
  await note.getByRole('button', { name: 'Adjust dates' }).click();
  await expect(page.locator('input[name=b_start]')).toBeFocused();
  await note.getByRole('button', { name: 'Compare all pitches' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('#relay-delta-heatmap')).toBeVisible();
  await expect(page).toHaveURL(/b_start=2025-04-01/);
  await expect(page).not.toHaveURL(/pitch_type=/);
});

test('clear pitch display hides pitch-type views, and All restores them', async ({ page }) => {
  await page.goto(compare);
  const controls = page.locator('.display-pitch-filter-actions');
  await controls.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('.display-pitch-filter-heading')).toContainText('0 /');
  await expect(page.locator('.pitch-display-chip[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator('.comparison-table')).toHaveCount(0);
  await expect(page.getByText('No pitch types selected.')).toBeVisible();
  await expect(page.locator('.compare-context')).toBeVisible();
  await controls.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.comparison-table')).toBeVisible();
});

test('phone comparison setup keeps presets compact and preserves dates when switching modes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await editComparison(page);
  const periods = page.locator('.compare-step--periods');
  await expect(periods.getByRole('button', { name: 'Presets' })).toHaveAttribute('aria-pressed', 'true');
  const first = periods.locator('input[name=a_start]');
  await expect(first).toBeHidden();
  await periods.getByRole('button', { name: 'Custom dates' }).click();
  await expect(first).toBeVisible();
  await expect(first).toHaveValue('2024-04-01');
  await first.fill('2024-04-03');
  await periods.getByRole('button', { name: 'Presets' }).click();
  await expect(periods.locator('.compare-period-preview')).toContainText('Apr 3');
  await expect(first).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.locator('.compare-result-header')).toContainText('Apr 3');
});
