import { expect, test } from '@playwright/test';

const profile = '/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS';

test('the season mix stays fixed while sorting and the MLB reference follows the selected pitch', async ({ page }) => {
  await page.goto(profile);
  const table = page.locator('.profile-arsenal-table');
  const mix = page.locator('.profile-mix-key');
  const reference = page.getByRole('group', { name: 'Splitter (FS) velocity reference' });
  await expect(mix.locator('span')).toHaveText(['FF 53.7%', 'FS 37.4%', 'SL 8.8%', 'SI 0.1%']);
  await expect(reference.locator('dd')).toHaveText(['84.9 mph', '86.3 mph', '-1.4 mph', '36 of 100']);
  await expect(reference).toContainText('146 pitchers');
  await table.getByRole('button', { name: 'Sort by Whiffs / pitch' }).click();
  await expect(table.getByRole('row').nth(1)).toContainText('Splitter');
  await expect(mix.locator('span').first()).toHaveText('FF 53.7%');
  await table.getByRole('button', { name: 'Sinker (SI)' }).press('Enter');
  await expect(page).toHaveURL(/pitch_type=SI/);
  await expect(page.locator('.profile-no-reference')).toContainText('2 pitches (30 required)');
  await expect(reference).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 800 });
  await table.getByRole('button', { name: 'Splitter (FS)' }).click();
  await expect(reference).toBeVisible();
  await expect(page.locator('.profile-arsenal-detail')).toContainText('1,134');
});

test('paired charts share pitch emphasis and restore a pinned game after hover', async ({ page }) => {
  await page.goto(profile);
  const charts = page.locator('#profile-arsenal-trends');
  const mix = charts.getByRole('img', { name: /Pitch Mix by game/ });
  const velocity = charts.getByRole('img', { name: /Velocity by game/ });
  const dates = charts.locator('time');
  const splitterKeys = charts.getByRole('button', { name: /^FS:/ });
  await splitterKeys.first().press('Enter');
  await expect(splitterKeys.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(charts.locator('.profile-series[data-highlight="true"]')).toHaveCount(2);
  await mix.press('Home');
  await expect(dates).toHaveText(['Mar 28, 2025', 'Mar 28, 2025']);
  await velocity.scrollIntoViewIfNeeded();
  const bounds = await velocity.boundingBox();
  await page.mouse.move(bounds!.x + bounds!.width - 5, bounds!.y + 60);
  await expect(dates).toHaveText(['Sep 28, 2025', 'Sep 28, 2025']);
  await page.mouse.move(0, 0);
  await expect(dates).toHaveText(['Mar 28, 2025', 'Mar 28, 2025']);
  await expect(velocity.boundingBox()).resolves.toEqual(bounds);
  await charts.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(dates).toHaveText(['Sep 2025', 'Sep 2025']);
  await expect(page).toHaveURL(/pitch_type=FS/);
});
