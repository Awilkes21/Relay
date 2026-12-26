import { expect, test } from '@playwright/test';
import type { ProfileSummaryResponse } from '../src/api';

const profile = '/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS';

function doubleheaderSummary(): ProfileSummaryResponse {
  function pitch(pitch_type: string, count: number, velocity: number, whiffs = 0) {
    return {
      pitch_type, count, velocity, whiffs, strikes: whiffs, located_count: count, zone_count: 0,
      spin: 1800, ivb: 10, hb: -4, arm_angle: 35, balls_in_play: 0, contacted_count: 0,
      hard_contact_count: 0, average_exit_velocity: null, max_exit_velocity: null,
    };
  }
  const arsenal = [pitch('FF', 14, 95), pitch('FS', 8, 85, 3), pitch('SL', 8, 81)];
  const first = { bucket: '2025-07-20', game_pk: 99999 };
  const second = { bucket: '2025-07-20', game_pk: 100001 };
  return {
    pitch_count: 30,
    metrics: { strike_rate: 0.1, whiff_rate: 0.1, zone_rate: 0 },
    arsenal,
    bucketed: {
      game: [
        { bucket: '2025-07-01', ...pitch('FF', 6, 95) },
        { ...second, ...pitch('FS', 2, 88) },
        { ...first, ...pitch('FF', 4, 95) },
        { ...first, ...pitch('FS', 6, 84, 3) },
        { ...second, ...pitch('SL', 8, 81) },
        { bucket: '2025-07-25', game_pk: null, ...pitch('FF', 4, 95) },
      ],
      month: arsenal.map(row => ({ ...row, bucket: '2025-07', game_pk: null })),
    },
  };
}

test('same-day games have separate samples, inspection targets and labels but one monthly total', async ({ page }) => {
  await page.route('**/pitches/profile/summary?*', route => route.fulfill({ json: doubleheaderSummary() }));
  await page.goto(profile + '&analysis=Outcomes');
  await expect(page.locator('.profile-season-context')).toContainText('4 games');
  await expect(page.getByLabel('Selected pitch sample')).toContainText('8 pitches in 2 games');
  await expect(page.getByRole('button', { name: 'Compare last two games with FS' })).toBeEnabled();

  const arsenal = page.locator('#profile-arsenal-trends');
  const mix = arsenal.getByRole('img', { name: 'Pitch Mix by game, 4 observed periods' });
  const share = arsenal.getByRole('group', { name: 'Pitch Mix values' }).getByRole('button', { name: /^FS:/ });
  const speed = arsenal.getByRole('group', { name: 'Velocity values' }).getByRole('button', { name: /^FS:/ });
  await expect(arsenal.locator('time')).toHaveText(['Jul 25, 2025', 'Jul 25, 2025']);
  await mix.press('ArrowLeft');
  await expect(arsenal.locator('time')).toHaveText(['Jul 20, 2025 #100001', 'Jul 20, 2025 #100001']);
  await expect(share).toContainText('20.0%');
  await expect(speed).toContainText('88.0 mph');
  expect(await mix.locator('circle').evaluateAll(points => new Set(points.map(p => p.getAttribute('cx'))).size)).toBe(4);
  await mix.press('ArrowLeft');
  await expect(arsenal.locator('time')).toHaveText(['Jul 20, 2025 #99999', 'Jul 20, 2025 #99999']);
  await expect(arsenal.locator('time').first()).toHaveAttribute('datetime', '2025-07-20');
  await expect(share).toContainText('60.0%');
  await expect(speed).toContainText('84.0 mph');
  await mix.press('Home');
  await expect(arsenal.locator('time')).toHaveText(['Jul 1, 2025', 'Jul 1, 2025']);

  const outcomes = page.getByRole('tabpanel', { name: 'Outcomes' });
  const context = outcomes.locator('.profile-outcome-context');
  await expect(context).toContainText('Jul 20, 2025 #100001');
  await expect(context).toContainText('0 / 2 pitches');
  await outcomes.getByRole('img', { name: 'Outcomes by game, 2 observed periods' }).press('ArrowLeft');
  await expect(context).toContainText('Jul 20, 2025 #99999');
  await expect(context).toContainText('3 / 6 pitches');
  await expect(outcomes.getByRole('status')).toContainText('Jul 20, 2025 #99999. Whiffs / pitch: 50.0 percent');
  await arsenal.getByRole('button', { name: 'Month' }).click();
  await expect(arsenal.locator('time')).toHaveText(['Jul 2025', 'Jul 2025']);
  await expect(share).toContainText('26.7%');
  await expect(speed).toContainText('85.0 mph');
  await expect(context).toContainText('3 / 8 pitches');
  await expect(page.getByLabel('Selected pitch sample')).toContainText('8 pitches in 2 games');
});

test('tracking and the compare shortcut use the games with this pitch, even on the same day', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/pitches/profile/summary?*', route => route.fulfill({ json: doubleheaderSummary() }));
  await page.goto(profile + '&analysis=Tracking');
  const velocity = page.locator('.profile-trend-panel').first();
  const plot = velocity.getByRole('img');
  await plot.press('Home');
  await expect(velocity.getByRole('status')).toContainText('Jul 20, 2025 #99999: 84.0 miles per hour');
  await plot.press('ArrowRight');
  await expect(velocity.locator('.profile-trend-stat')).toContainText('Jul 20, 2025 #100001');
  await expect(plot.locator('circle title').last()).toContainText('Jul 20, 2025 #100001: 88.0 mph');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  const arsenal = page.locator('.profile-arsenal-table');
  await arsenal.getByRole('button', { name: 'Slider (SL)' }).click();
  await expect(velocity.locator('.profile-trend-stat')).toContainText('Jul 20, 2025 #100001');
  await expect(page.getByRole('button', { name: 'Choose comparison period' })).toBeEnabled();
  await arsenal.getByRole('button', { name: 'Splitter (FS)' }).click();
  const request = page.waitForRequest('**/compare/pitcher?*');
  await page.getByRole('button', { name: 'Compare last two games with FS' }).click();
  const params = new URL((await request).url()).searchParams;
  expect(params.get('pitch_type')).toBe('FS');
  expect(params.get('a_game_pk')).toBe('99999');
  expect(params.get('b_game_pk')).toBe('100001');
});

test('an unavailable explicit pitch stays in the URL until an actual arsenal pitch is selected', async ({ page }) => {
  await page.goto(profile.replace('pitch_type=FS', 'pitch_type=KN') + '&analysis=Tracking');
  const notice = page.locator('.profile-missing-pitch');
  const table = page.locator('.profile-arsenal-table');
  await expect(notice).toContainText('No data for Knuckleball (KN) in 2025.');
  await expect(table.locator('.profile-arsenal-pick')).toHaveCount(4);
  await expect(table.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('#profile-arsenal-trends')).toBeVisible();
  await expect(page.locator('#profile-pitch-trends, .profile-arsenal-detail, .profile-reference, .profile-no-reference')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Pitch trends' })).toHaveCount(0);
  await expect(page.locator('.profile-filter-panel .form-actions')).toHaveCount(0);
  await expect(page).toHaveURL(/pitch_type=KN/);

  await table.getByRole('button', { name: 'Splitter (FS)' }).press('Enter');
  await expect(notice).toHaveCount(0);
  await expect(page).toHaveURL(/pitch_type=FS/);
  await expect(page.getByRole('tabpanel', { name: 'Tracking' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Explorer' })).toHaveAttribute('href', /pitch_type=FS/);
  await expect(page.getByRole('button', { name: 'Compare last two games with FS' })).toBeEnabled();
});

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
