import { test, expect } from '@playwright/test';

test('coverage cells distinguish a missing season and open the exact player or club year', async ({ page, context }) => {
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
  const team = matrix.getByRole('link', { name: 'Open Toronto Blue Jays, 2025, 3,030 pitches' });
  const [opened] = await Promise.all([context.waitForEvent('page'), team.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(opened).toHaveURL(/view=teams&team=TOR&season=2025/);
    await expect(opened.locator('.team-summary')).toContainText('3,030');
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
