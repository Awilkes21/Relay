import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Keep a real profile on page two of the filtered results and the last page overall.
  const results = Array.from({ length: 465 }, (_, i) => ({
    pitcher: 9000000 + i, player_name: `Fixture ${i}, ${i < 25 ? 'Kevin' : 'Test'}`,
    seasons: [2025], pitch_count: 1, first_game_date: '2025-04-01', last_game_date: '2025-04-01',
  }));
  results.push({
    pitcher: 592332, player_name: 'Gausman, Kevin', seasons: [2024, 2025],
    pitch_count: 2, first_game_date: '2024-04-01', last_game_date: '2025-04-01',
  });
  await page.route('**/pitchers', route => route.fulfill({ json: { count: results.length, results } }));
});

test('coverage pages matching pitchers but keeps annual totals and all teams', async ({ page }) => {
  const results = Array.from({ length: 30 }, (_, i) => ({ team: `T${i}`, season: 2025, pitch_count: 10 }));
  await page.route('**/teams', route => route.fulfill({ json: { results, missing_fields: [] } }));
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  const pager = matrix.getByRole('group', { name: 'Coverage pagination' });
  const status = pager.getByRole('status');
  const previous = pager.getByRole('button', { name: 'Previous coverage page' });
  const next = pager.getByRole('button', { name: 'Next coverage page' });
  const rows = matrix.locator('tbody tr');
  const totals = matrix.getByRole('row', { name: /All pitchers/ });
  await expect(rows).toHaveCount(25);
  await expect(status).toHaveText('1-25 of 466 matching pitchers');
  await expect(previous).toBeDisabled();
  await expect(totals).toContainText('466 pitchers');
  await pager.getByRole('combobox').selectOption({ label: '19 of 19' });
  await expect(status).toHaveText('451-466 of 466 matching pitchers');
  await expect(rows).toHaveCount(16);
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(status).toHaveText('426-450 of 466 matching pitchers');

  const search = matrix.getByRole('searchbox');
  await search.fill('Kevin');
  await expect(status).toHaveText('1-25 of 26 matching pitchers');
  await search.fill('592332');
  await expect(pager).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Kevin Gausman');
  await expect(totals).toContainText('466 pitchers');
  await search.clear();
  await next.click();
  await matrix.getByRole('button', { name: 'By team' }).click();
  await expect(pager).toHaveCount(0);
  await expect(rows).toHaveCount(30);
  await matrix.getByRole('button', { name: 'By pitcher' }).click();
  await expect(status).toHaveText('1-25 of 466 matching pitchers');
});

test('Back restores the filtered pitcher page, mobile season and focused cell', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  const search = matrix.getByRole('searchbox');
  const season = matrix.getByRole('combobox', { name: 'Coverage season' });
  await search.fill('Kevin');
  await matrix.getByRole('button', { name: 'Next coverage page' }).click();
  await season.selectOption('2024');
  const cell = matrix.getByRole('link', { name: 'Open Kevin Gausman, 2024' });
  await cell.press('Enter');
  await expect(page).toHaveURL(/view=profile.*pitcher_id=592332.*season=2024/);
  await page.goBack();
  await expect(search).toHaveValue('Kevin');
  await expect(matrix.getByRole('combobox', { name: 'Coverage page' })).toHaveValue('1');
  await expect(season).toHaveValue('2024');
  await expect(cell).toBeFocused();
});
