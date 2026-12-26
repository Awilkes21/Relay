import { expect, test } from '@playwright/test';

const matchup = '/?view=compare&pitcher_id=669373&b_pitcher_id=694973'
  + '&a_start=2025-03-01&a_end=2025-09-30&b_start=2025-03-01&b_end=2025-09-30';

test('the pitch-rate summary uses both complete samples and a shared percent scale', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher');
  await page.goto(matchup + '&show_pitches=CH');
  const { period_a, period_b, deltas } = await (await response).json();
  const table = page.getByRole('table', { name: 'Usage by pitch type' });
  await expect(page.locator('.comparison-table tbody tr')).toHaveCount(1);
  const row = table.getByRole('row', { name: /Sweeper/ });
  await expect(row.locator('td').nth(1)).toHaveText('0.0%');
  await expect(row.locator('td').last()).toHaveText('+' + (deltas.pitch_usage.ST.rate * 100).toFixed(1));
  const shares = await table.getByRole('row', { name: /Changeup/ }).locator('.ledger-bars span')
    .evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().width / bar.parentElement!.clientWidth));
  expect(shares[0]).toBeCloseTo(period_a.metrics.pitch_usage.CH.rate, 2);
  expect(shares[1]).toBeCloseTo(period_b.metrics.pitch_usage.CH.rate, 2);

  const modes = page.getByRole('group', { name: 'Pitch rate' });
  await modes.getByRole('button', { name: 'Whiffs / pitch' }).press('Enter');
  const whiffs = page.getByRole('table', { name: 'Whiffs / pitch by pitch type' });
  await expect(whiffs.getByRole('row', { name: /Sweeper/ }).locator('td').nth(1)).toHaveText('-');
  await expect(whiffs.getByRole('row', { name: /Sweeper/ }).locator('td').last()).toHaveText('-');
  await modes.getByRole('button', { name: 'Zone rate' }).press('Enter');
  const zone = page.getByRole('table', { name: 'Zone rate by pitch type' });
  await expect(zone.getByRole('row', { name: /Changeup/ }).locator('td').nth(1))
    .toHaveText((period_a.metrics.zone_rate_by_pitch_type.CH * 100).toFixed(1) + '%');
  await expect(page).toHaveURL(/show_pitches=CH/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('single-pitch scope compares shape in pitcher view instead of two 100% bars', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 840 });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher');
  await page.goto(matchup + '&pitch_type=CH');
  const { deltas } = await (await response).json();
  await expect(page.getByRole('heading', { name: 'Changeup shape' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Pitch rate' })).toHaveCount(0);
  const hb = page.locator('.ledger-single').getByRole('row', { name: /HB \(in\)/ });
  await expect(hb.locator('td').last()).toHaveText('+' + (-deltas.average_horizontal_break.CH).toFixed(1));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('keyboard selection from available pitchers moves focus into matchup setup', async ({ page }) => {
  await page.goto('/?view=compare');
  const shortcuts = page.locator('.ledger-directory').getByRole('button');
  await expect(shortcuts).toHaveCount(12);
  const name = await shortcuts.last().locator('strong').innerText();
  await shortcuts.last().press('Enter');
  await expect(page.getByLabel('Compare against')).toBeFocused();
  await expect(page.locator('#compare-pitcher-search')).toHaveValue(name);
  await expect(page.getByRole('button', { name: 'Custom dates' })).toBeVisible();
});
