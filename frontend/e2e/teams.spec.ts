import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const toronto = '/?view=teams&team=TOR&season=2025';

test('a pitcher profile links to the clubs in the active cached season', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS');
  const header = page.locator('.profile-hero');
  const tor = header.getByRole('link', { name: 'Toronto Blue Jays' });
  await expect(tor).toHaveAttribute('href', '?view=teams&team=TOR&season=2025');
  const [opened] = await Promise.all([context.waitForEvent('page'), tor.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(opened.locator('.team-summary')).toContainText('3,030');
    await expect(page).toHaveURL(/view=profile.*season=2025.*pitch_type=FS/);
  } finally { await opened.close(); }
  await header.getByRole('button', { name: '2021' }).click();
  await expect(header.getByRole('link', { name: 'San Francisco Giants' })).toHaveAttribute('href', '?view=teams&team=SF&season=2021');
  await expect(tor).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('profile club links show each observed club count and omit clubs from legacy responses', async ({ page }) => {
  await page.route('**/pitches/profile/summary?*', async route => {
    const response = await route.fetch();
    const result = await response.json();
    if (new URL(route.request().url()).searchParams.get('season') === '2025') {
      result.clubs = [{ team: 'TOR', pitch_count: 2800 }, { team: 'SF', pitch_count: 230 }];
    } else {
      delete result.clubs;
    }
    await route.fulfill({ response, json: result });
  });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025');
  const clubs = page.getByRole('list', { name: 'Clubs in this cached season' });
  await expect(clubs.getByRole('listitem')).toHaveText(['Toronto Blue Jays2,800 pitches', 'San Francisco Giants230 pitches']);
  await page.locator('.profile-hero').getByRole('button', { name: '2024' }).click();
  await expect(page.locator('.profile-hero h3')).toHaveText('Kevin Gausman | 2024');
  await expect(page.locator('.profile-season-context')).toContainText('2,868 pitches');
  await expect(clubs).toHaveCount(0);
});

test('a real multi-club season opens the same stint as the club table and returns to the full season', async ({ page, request, context }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const season = '2026';
  const profilePath = `/?view=profile&pitcher_id=592332&season=${season}&pitch_type=FS`;
  await page.goto(profilePath);
  const clubs = page.getByRole('list', { name: 'Clubs in this cached season' });
  const summary = await (await request.get(`/pitches/profile/summary?pitcher_id=592332&season=${season}`)).json();
  expect(summary.clubs.map((row: { team: string }) => row.team).sort()).toEqual(['CHC', 'TOR']);
  const toronto = summary.clubs.find((row: { team: string }) => row.team === 'TOR').pitch_count.toLocaleString('en-US');
  const seasonPitchCount = summary.clubs.reduce((n: number, row: { pitch_count: number }) => n + row.pitch_count, 0).toLocaleString('en-US');

  const stint = clubs.getByRole('link', { name: `Explore ${toronto} pitches for Toronto Blue Jays` });
  await expect(stint).toHaveAttribute('href', /view=explorer.*pitcher_id=592332.*season=2026.*team=TOR/);
  await expect(stint).not.toHaveAttribute('href', /pitch_type=/);
  const [opened] = await Promise.all([context.waitForEvent('page'), stint.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(opened.locator('.explorer-search-bar')).toContainText(`${toronto} pitches`);
    await expect(opened.locator('.explorer-search-bar')).toContainText('All pitches');
    await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  } finally { await opened.close(); }

  await stint.click();
  const bar = page.locator('.explorer-search-bar');
  await expect(bar).toContainText(`${toronto} pitches`);
  await bar.getByRole('link', { name: 'Season Profile' }).click();
  await expect(page.locator('.profile-season-context > p')).toHaveText(`${seasonPitchCount} pitches`);
  await expect(clubs.getByRole('listitem')).toHaveCount(2);

  await clubs.getByRole('link', { name: 'Toronto Blue Jays', exact: true }).click();
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Kevin Gausman', exact: true }) });
  await expect(row.getByRole('cell', { name: toronto, exact: true })).toBeVisible();
  await row.getByRole('link', { name: 'Explore Kevin Gausman for TOR' }).click();
  await expect(bar).toContainText(`${toronto} pitches`);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Toronto Blue Jays', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('a partially team-tagged season accounts for pitches without a club', async ({ page }) => {
  await page.route('**/pitches/profile/summary?*', async route => {
    const response = await route.fetch();
    const result = await response.json();
    result.clubs = [{ team: 'TOR', pitch_count: 3029 }];
    await route.fulfill({ response, json: result });
  });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025');
  const clubs = page.getByRole('list', { name: 'Clubs in this cached season' });
  await expect(clubs.getByRole('link', { name: 'Explore 3,029 pitches for Toronto Blue Jays' })).toBeVisible();
  await expect(clubs.getByRole('listitem').last()).toHaveText('Club unknown1 pitch');
  await expect(clubs.getByRole('listitem').last().getByRole('link')).toHaveCount(0);
});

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

test('a failed club drilldown keeps the intended Explorer scope on reload', async ({ page }) => {
  await page.goto(toronto);
  const explore = page.getByRole('link', { name: 'Explore Kevin Gausman for TOR' });
  await expect(explore).toBeVisible();
  await page.route('**/pitches?*', route => route.fulfill({ status: 503 }), { times: 1 });
  await explore.click();
  await expect(page.getByRole('button', { name: 'Retry search' })).toBeVisible();
  const { searchParams } = new URL(page.url());
  expect(Object.fromEntries(searchParams)).toMatchObject({
    view: 'explorer', pitcher_id: '592332', team: 'TOR', season: '2025',
  });
  await page.reload();
  await expect(page.locator('.explorer-search-bar')).toContainText('Toronto Blue Jays');
  await expect(page.locator('.explorer-search-bar')).toContainText('3,030 pitches');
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
  const upper = Math.max(1, Math.ceil(Math.max(...result.months.map((month: { whiff_rate: number }) => month.whiff_rate)) * 10));
  await expect(months).toHaveAccessibleDescription(`Scale: 0 to ${upper * 10}%`);
  const first = await months.locator('i').first().evaluate(bar => Number.parseFloat(bar.style.width));
  expect(first).toBeCloseTo(100 * result.months[0].whiff_rate / (upper / 10), 2);
});

test('club month chart distinguishes a missing rate from a measured zero', async ({ page }) => {
  await page.route('**/teams/TOR?*', async route => {
    const response = await route.fetch();
    const result = await response.json();
    result.months[0].whiff_rate = null;
    result.months[1].whiff_rate = 0;
    await route.fulfill({ response, json: result });
  });
  await page.goto(toronto);
  await page.getByRole('button', { name: 'Whiffs / pitch', exact: true }).last().click();
  const rows = page.getByRole('list', { name: 'Whiffs / pitch by month' }).getByRole('listitem');
  await expect(rows.nth(0)).toContainText('Unavailable');
  await expect(rows.nth(0).locator('i')).toHaveCount(0);
  await expect(rows.nth(1)).toContainText('0.0%');
  await expect(rows.nth(1).locator('i')).toHaveCSS('width', '0px');
});

test('phone team directory keeps filters on one line and opens a long club name by touch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/?view=teams&season=2025');
    const year = page.getByRole('combobox', { name: 'Team season' });
    const filter = page.getByRole('searchbox', { name: 'Club' });
    await expect(filter).toBeVisible();
    expect((await year.boundingBox())?.y).toBe((await filter.boundingBox())?.y);
    await filter.tap();
    await filter.fill('diamondbacks');
    const club = page.getByRole('link', { name: 'Arizona Diamondbacks' });
    await expect(club).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await club.tap();
    await expect(page.getByRole('heading', { name: 'Arizona Diamondbacks', exact: true })).toBeFocused();
    await expect(page.locator('.team-summary')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('club search recognizes alternate codes and opens only an unambiguous match on Enter', async ({ page }) => {
  await page.route('**/teams', async route => {
    const response = await route.fetch();
    const body = await response.json();
    const covered = new Set(body.results.filter((row: { season: number }) => row.season === 2026).map((row: { team: string }) => row.team));
    for (const team of ['LAA', 'STL']) {
      if (!covered.has(team)) body.results.push({ team, season: 2026, pitch_count: 1, pitcher_count: 1, game_count: 1 });
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto('/?view=teams&season=2026');
  const filter = page.getByRole('searchbox', { name: 'Club' });
  await filter.fill('Los Angeles');
  await expect(page.getByRole('link', { name: 'Los Angeles Dodgers' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Los Angeles Angels' })).toBeVisible();
  await filter.press('Enter');
  await expect(page.getByRole('heading', { name: 'Team pitching' })).toBeVisible();
  await filter.fill('jays tor');
  await expect(page.locator('.team-table tbody tr')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Toronto Blue Jays' })).toBeVisible();
  await filter.fill('st louis');
  await expect(page.getByRole('link', { name: 'St. Louis Cardinals' })).toBeVisible();
  await filter.fill('not cached');
  await expect(page.getByRole('status').filter({ hasText: 'No teams match this search.' })).toBeVisible();
  await filter.fill('ARI');
  await expect(page.getByRole('link', { name: 'Arizona Diamondbacks' })).toBeVisible();
  await filter.press('Enter');
  await expect(page.getByRole('heading', { name: 'Arizona Diamondbacks', exact: true })).toBeFocused();
  await expect(page).toHaveURL(/team=AZ&season=2026/);
});

test('larger club tables filter by pitcher name without changing club totals or scope', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 840 });
  const index = await (await request.get('/pitchers')).json();
  await page.route('**/teams/TOR?season=2026', async route => {
    const response = await route.fetch();
    const profile = await response.json();
    const present = new Set(profile.pitchers.map((row: { pitcher: number }) => row.pitcher));
    const extras = index.results.filter((row: { pitcher: number }) => !present.has(row.pitcher));
    // Expand only the list in this browser fixture to exercise layout, not to model a real Toronto roster.
    profile.pitchers.push(...extras.map(({ pitcher, player_name }: { pitcher: number; player_name: string }) => ({
      pitcher, player_name, pitch_count: 0, game_count: 0, velocity: null, whiff_rate: null,
    })));
    await route.fulfill({ response, json: profile });
  });
  await page.goto('/?view=teams&team=TOR&season=2026');
  const filter = page.getByRole('searchbox', { name: 'Filter club pitchers' });
  const table = page.locator('.team-pitchers');
  const summary = page.locator('.team-summary');
  await expect(table.locator('tbody tr')).toHaveCount(index.results.length);
  const totals = await summary.innerText();
  await filter.fill('gaus, ke');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.getByRole('link', { name: 'Kevin Gausman', exact: true })).toBeVisible();
  await expect(page.getByText(`1 of ${index.results.length} cached pitchers`, { exact: true })).toBeVisible();
  await filter.fill('not cached');
  await expect(page.getByText('No cached pitchers match this search.')).toBeVisible();
  expect(await summary.innerText()).toBe(totals);
  await filter.fill('cease');
  await table.getByRole('link', { name: 'Explore Dylan Cease for TOR' }).click();
  await expect(page).toHaveURL(/team=TOR/);
  await expect(page.locator('.explorer-search-bar')).toContainText('Dylan Cease');
  await page.goto(toronto);
  await expect(page.locator('.team-pitchers tbody tr')).toHaveCount(1);
  await expect(filter).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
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
