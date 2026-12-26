import { test, expect, type APIRequestContext } from '@playwright/test';

async function torontoPitchCount(request: APIRequestContext) {
  const response = await request.get('/teams/TOR?season=2025');
  await expect(response).toBeOK();
  const { summary } = await response.json();
  expect(summary.pitcher_count).toBeGreaterThan(1);
  return summary.pitch_count.toLocaleString('en-US');
}

test('coverage cells distinguish a missing season and open the exact player or club year', async ({ page, context, request }) => {
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  const search = matrix.getByRole('searchbox');
  await search.fill('Gerrit Cole');
  await expect(matrix.getByRole('row', { name: /Gerrit Cole/ })).toContainText('Not cached');
  await expect(matrix.getByRole('link', { name: 'Open Gerrit Cole, 2025' })).toHaveCount(0);
  const pitcher = matrix.getByRole('link', { name: 'Open Gerrit Cole, 2024' });
  await expect(pitcher).toHaveAttribute('href', /view=profile.*season=2024/);
  await pitcher.click();
  await expect(page.locator('.profile-hero h3')).toHaveText('Gerrit Cole | 2024');
  await page.goBack();
  await matrix.getByRole('button', { name: 'By team' }).click();
  await search.fill('Toronto');
  const total = await torontoPitchCount(request);
  const team = matrix.getByRole('link', { name: `Open Toronto Blue Jays, 2025, ${total} pitches`, exact: true });
  const [opened] = await Promise.all([context.waitForEvent('page'), team.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(opened).toHaveURL(/view=teams&team=TOR&season=2025/);
    await expect(opened.locator('.team-summary dd').first()).toHaveText(total);
    await expect(search).toHaveValue('Toronto');
  } finally { await opened.close(); }
});

test('mobile coverage keeps the name and selected season visible without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  await matrix.getByRole('combobox', { name: /Coverage season/ }).selectOption('2022');
  await expect(matrix.getByRole('columnheader')).toHaveCount(2);
  await expect(matrix.getByRole('columnheader', { name: '2022' })).toBeVisible();
  const table = matrix.getByRole('region', { name: 'Season coverage table' });
  expect(await table.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('Back from a club restores the filtered coverage matrix and active season cell', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  const byTeam = matrix.getByRole('button', { name: 'By team' });
  const search = matrix.getByRole('searchbox');
  const season = matrix.getByRole('combobox', { name: 'Coverage season' });
  await byTeam.click();
  await search.fill('Toronto');
  await season.selectOption('2025');
  const total = await torontoPitchCount(request);
  const club = matrix.getByRole('link', { name: `Open Toronto Blue Jays, 2025, ${total} pitches`, exact: true });
  await club.focus();
  await club.press('Enter');
  await expect(page.locator('.team-summary dd').first()).toHaveText(total);
  await page.goBack();
  await expect(byTeam).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('Toronto');
  await expect(season).toHaveValue('2025');
  await expect(club).toBeFocused();
  await page.goForward();
  await expect(page.locator('.team-summary dd').first()).toHaveText(total);
  await page.goBack();
  await expect(club).toBeFocused();
});
