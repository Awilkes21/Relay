import { test, expect } from '@playwright/test';

test('club search retains the season denominator and sorts per game with unavailable values last', async ({ page }) => {
  await page.route('**/teams', route => route.fulfill({ json: { missing_fields: [], results: [
    { team: 'PHI', season: 2026, pitch_count: 900, pitcher_count: 2, game_count: 10 },
    { team: 'AZ', season: 2025, pitch_count: 400, pitcher_count: 2, game_count: 8 },
    { team: 'TOR', season: 2025, pitch_count: 100, pitcher_count: 1, game_count: 1 },
    { team: 'SEA', season: 2025, pitch_count: 30, pitcher_count: 1, game_count: 0 },
  ] } }));
  await page.goto('/?view=teams&season=2025');
  const search = page.getByRole('searchbox', { name: 'Club' });
  await search.fill('Toronto');
  await expect(page.getByText('530 cached pitches')).toBeVisible();
  const table = page.getByRole('table', { name: 'Pitching coverage by club in 2025' });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  expect(await table.locator('.ledger-track i').evaluate(bar => bar.style.width)).toBe('25%');
  await search.clear();
  const perGame = table.getByRole('button', { name: 'Pitches / game' });
  const names = table.getByRole('link');
  await perGame.press('Enter');
  await expect(names).toHaveText(['Toronto Blue Jays', 'Arizona Diamondbacks', 'Seattle Mariners']);
  await perGame.press('Enter');
  await expect(names).toHaveText(['Arizona Diamondbacks', 'Toronto Blue Jays', 'Seattle Mariners']);
  await expect(table.locator('tbody tr').last().getByRole('cell').last()).toHaveText('-');
});

test('club rates and monthly markers use the cached season aggregate, not the mean of months', async ({ page }) => {
  await page.route('**/teams/TOR?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.summary.whiff_rate = 0.125;
    data.months = [
      { month: '2025-04', pitch_count: 100, whiff_rate: 0.2 },
      { month: '2025-05', pitch_count: 300, whiff_rate: 0.1 },
    ];
    await route.fulfill({ response, json: data });
  });
  await page.goto('/?view=teams&team=TOR&season=2025');
  await expect(page.locator('.team-summary')).toContainText('12.5%');
  const months = page.getByRole('region', { name: 'Monthly pitching' });
  await expect(months.locator('.club-rate-tick')).toHaveCount(0);
  await months.getByRole('button', { name: 'Whiffs / pitch' }).press('Enter');
  await expect(months.getByText('Season: 12.5%')).toBeVisible();
  expect(await months.locator('.club-rate-tick').evaluateAll(ticks => ticks.map(t => t.style.left)))
    .toEqual(['62.5%', '62.5%']);
});

test('coverage resolves team aliases and preserves all-club totals and shading through filters', async ({ page }) => {
  await page.route('**/teams', route => route.fulfill({ json: { missing_fields: [], results: [
    { team: 'AZ', season: 2025, pitch_count: 200, pitcher_count: 1, game_count: 2 },
    { team: 'SEA', season: 2025, pitch_count: 300, pitcher_count: 1, game_count: 3 },
    { team: 'SD', season: 2024, pitch_count: 600, pitcher_count: 1, game_count: 6 },
  ] } }));
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  await matrix.getByRole('button', { name: 'By team' }).click();
  const search = matrix.getByRole('searchbox');
  const arizona = matrix.getByRole('link', { name: 'Open Arizona Diamondbacks, 2025, 200 pitches' });
  const shade = await arizona.evaluate(link => getComputedStyle(link).backgroundColor);
  await search.fill('ARI');
  await expect(arizona).toHaveCSS('background-color', shade);
  await expect(matrix.getByRole('link')).toHaveCount(1);
  await expect(matrix.getByText('500 pitches')).toBeVisible();
  await search.fill('SDP');
  await expect(matrix.getByRole('link', { name: 'Open San Diego Padres, 2024, 600 pitches' })).toBeVisible();
});
