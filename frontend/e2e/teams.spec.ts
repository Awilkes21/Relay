import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const toronto = '/?view=teams&team=TOR&season=2025';

test('team directory, profile links and an Explorer drilldown retain the club and year', async ({ page, request, context }) => {
  await page.goto('/?view=teams&season=2025');
  await page.getByRole('searchbox', { name: 'Club' }).fill('toronto');
  await expect(page.locator('.team-table tbody tr')).toHaveCount(1);
  const club = page.getByRole('link', { name: 'Toronto Blue Jays', exact: true });
  await expect(club).toHaveAttribute('href', '?view=teams&team=TOR&season=2025');
  await club.click();
  await expect(page).toHaveURL(/team=TOR&season=2025/);
  await expect(page.getByRole('heading', { name: 'Toronto Blue Jays', exact: true })).toBeFocused();
  await expect(page.locator('.team-summary')).toContainText('3,030');
  await expect(page.getByRole('heading', { name: 'Monthly pitching' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Team pitching', exact: true })).toBeVisible();
  await page.goForward();
  const profile = await (await request.get('/teams/TOR?season=2025')).json();
  expect(profile.summary.pitch_count).toBe(profile.arsenal.reduce((sum: number, row: { pitch_count: number }) => sum + row.pitch_count, 0));
  await page.reload();
  const explore = page.getByRole('link', { name: 'Explore Kevin Gausman for TOR' });
  await expect(explore).toHaveAttribute('href', /view=explorer.*pitcher_id=592332.*team=TOR.*season=2025/);
  const [opened] = await Promise.all([context.waitForEvent('page'), explore.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(opened.locator('.explorer-search-bar')).toContainText('Toronto Blue Jays');
    await expect(opened.locator('.explorer-search-bar')).toContainText('3,030 pitches');
    await expect(page).toHaveURL(/view=teams&team=TOR&season=2025/);
  } finally { await opened.close(); }
  const profileLink = page.getByRole('link', { name: 'Kevin Gausman', exact: true });
  await expect(profileLink).toHaveAttribute('href', /view=profile.*pitcher_id=592332.*season=2025/);
  await explore.click();
  await expect(page.locator('.explorer-search-bar')).toContainText('Toronto Blue Jays');
  await expect(page.locator('.explorer-search-bar')).toContainText('3,030 pitches');
  await expect(page).toHaveURL(/team=TOR/);
  await page.getByRole('link', { name: 'Toronto Blue Jays', exact: true }).click();
  await expect(page.locator('.team-summary')).toContainText('3,030');
  await page.goBack();
  await expect(page.locator('.explorer-search-bar')).toContainText('3,030 pitches');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Toronto Blue Jays' })).toBeVisible();
  await expect(page.locator('.team-summary')).toContainText('3,030');
});

test('club table sorting and monthly rates match the cached sample', async ({ page, request }) => {
  await page.goto('/?view=teams&team=PHI&season=2025');
  const table = page.locator('.team-pitchers');
  const names = table.locator('tbody th');
  await expect(names).toHaveCount(2);
  const defaultFirst = await names.first().innerText();
  await table.getByRole('button', { name: 'Pitches', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Pitches' })).toHaveAttribute('aria-sort', 'ascending');
  await expect(names.last()).toHaveText(defaultFirst);
  const result = await (await request.get('/teams/PHI?season=2025')).json();
  await page.getByRole('group', { name: 'Monthly metric' }).getByRole('button', { name: 'Whiffs / pitch' }).click();
  const months = page.getByRole('list', { name: 'Whiffs / pitch by month' });
  await expect(months.getByRole('listitem')).toHaveCount(result.months.length);
  await expect(months.getByRole('listitem').first()).toContainText(`${(100 * result.months[0].whiff_rate).toFixed(1)}%`);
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
