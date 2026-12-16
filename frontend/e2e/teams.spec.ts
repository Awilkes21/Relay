import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const toronto = '/?view=teams&team=TOR&season=2025';

test('team directory, profile links and an Explorer drilldown retain the club and year', async ({ page, request }) => {
  await page.goto('/?view=teams&season=2025');
  await page.getByRole('searchbox', { name: 'Club' }).fill('toronto');
  await expect(page.locator('.team-table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Toronto Blue Jays', exact: true }).click();
  await expect(page).toHaveURL(/team=TOR&season=2025/);
  await expect(page.locator('.team-summary')).toContainText('3,030');
  await expect(page.getByRole('heading', { name: 'Monthly coverage' })).toBeVisible();
  const profile = await (await request.get('/teams/TOR?season=2025')).json();
  expect(profile.summary.pitch_count).toBe(profile.arsenal.reduce((sum: number, row: { pitch_count: number }) => sum + row.pitch_count, 0));
  await page.reload();
  await page.getByRole('button', { name: 'Explore Kevin Gausman for TOR' }).click();
  await expect(page.locator('.explorer-search-bar')).toContainText('Toronto Blue Jays');
  await expect(page.locator('.explorer-search-bar')).toContainText('3,030 pitches');
  await expect(page).toHaveURL(/team=TOR/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Toronto Blue Jays' })).toBeVisible();
  await expect(page.locator('.team-summary')).toContainText('3,030');
});

test('missing club season recovers by selecting a covered season', async ({ page }) => {
  await page.goto('/?view=teams&team=TOR&season=2030');
  await expect(page.getByText('No cached pitches for this club and season.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Team season' }).selectOption('2025');
  await expect(page.locator('.team-summary')).toContainText('3,030');
});

for (const theme of ['light', 'dark']) {
  test(`team profile fits a phone and passes accessibility checks in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 850 });
    await page.addInitScript(theme => localStorage.setItem('relay.theme', theme), theme);
    await page.goto(toronto);
    await expect(page.locator('.team-summary')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target) }))).toEqual([]);
  });
}
