import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { CachedPitchersResponse } from '../src/api';

const profile = '/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS';
const explorer = '/?view=explorer&pitcher_name=Dylan+Cease&season=2025&pitch_type=KC';
const compare = '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01';
const teamDirectory = '/?view=teams&season=2025';
const teamProfile = '/?view=teams&team=TOR&season=2025';
const workspaceRoutes = ['/', profile, explorer, compare, '/?view=data', teamDirectory, teamProfile];

async function waitForWorkspace(page: import('@playwright/test').Page, route: string) {
  await expect(page.locator('main h2:visible').first()).toBeVisible();
  const content = {
    '/': '.index-table tbody tr',
    [profile]: '.profile-arsenal-row',
    [explorer]: '.collapsed-search-bar',
    [compare]: '.compare-result-header',
    '/?view=data': '.coverage-matrix-table tbody tr',
    [teamDirectory]: '.team-table tbody tr',
    [teamProfile]: '.team-summary',
  };
  await expect(page.locator(content[route]).first()).toBeVisible();
}

test('keyboard skip reaches each active workspace without creating history or returning to the header', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const route of workspaceRoutes) {
    await page.goto(route);
    await waitForWorkspace(page, route);
    const main = page.getByRole('main');
    await expect(page.getByRole('banner')).toBeVisible();
    const { href, historyLength } = await page.evaluate(() => ({ href: location.href, historyLength: history.length }));
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to workspace' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    expect(await skip.evaluate(link => link.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
    await expect(page).toHaveURL(href);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    await page.keyboard.press('Tab');
    await expect(main.locator(':focus')).toBeInViewport();
  }
});

test('Ask Relay keeps focus while working, leads to its result and restores focus on removal', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let parses = 0;
  await page.route('**/query', async route => {
    parses++;
    await held;
    await route.continue();
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  await waitForWorkspace(page, '/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Where did Kevin Gausman locate his splitter in 2025?');
  const ask = page.getByRole('button', { name: 'Ask Relay', exact: true });
  await ask.press('Enter');
  try {
    const busy = page.getByRole('button', { name: 'Working...' });
    await expect(busy).toBeFocused();
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Enter');
  } finally { release(); }
  const answer = page.getByRole('article', { name: 'Strike Zone', exact: true });
  await expect(answer.locator('.focused-answer-summary h3')).toBeFocused();
  await expect(answer.locator('.focused-answer-summary h3')).toHaveAccessibleDescription('Where did Kevin Gausman locate his splitter in 2025?');
  await answer.getByRole('button', { name: 'Remove Strike Zone answer' }).press('Enter');
  await expect(answer).toHaveCount(0);
  await expect(input).toBeFocused();
  expect(parses).toBe(1);
});

test('an inline answer does not steal focus after the user moves on', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/pitches?*', async route => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await waitForWorkspace(page, '/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Where did Kevin Gausman locate his splitter in 2025?');
  await input.press('Enter');
  const directory = page.getByRole('searchbox', { name: 'Find a pitcher' });
  try {
    await expect(page.getByRole('button', { name: 'Working...' })).toBeVisible();
    await directory.focus();
  } finally { release(); }
  await expect(page.getByRole('article', { name: 'Strike Zone', exact: true })).toBeVisible();
  await expect(directory).toBeFocused();
});

test('narrow Home puts pitcher search and all workspace links in the first viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Find a pitcher' });
  const ask = page.getByRole('textbox', { name: 'What do you want to see?' });
  const submit = page.getByRole('button', { name: 'Ask Relay', exact: true });
  await expect(search).toBeVisible();
  expect((await search.boundingBox())!.y).toBeLessThan(420);
  expect(Math.abs((await ask.boundingBox())!.y - (await submit.boundingBox())!.y)).toBeLessThan(3);
  const nav = page.getByRole('navigation', { name: 'Relay views' });
  expect(await nav.evaluate(el => el.scrollWidth)).toBe(await nav.evaluate(el => el.clientWidth));
  const examples = page.locator('.query-example-disclosure');
  await expect(examples.locator('.query-examples')).toBeHidden();
  await examples.locator('summary').press('Enter');
  await expect(examples.getByRole('button', { name: /How does Gausman's splitter look/ })).toBeVisible();
  await examples.locator('summary').press('Enter');
  await search.fill('cease');
  await search.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Dylan Cease');
});

test('demo profile opens directly and preserves splitter through reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/');
  await expect(page.locator('.query-example-disclosure')).toHaveAttribute('open', '');
  await page.getByRole('button', { name: /How does Gausman's splitter look/ }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await expect(page).toHaveURL(/pitch_type=FS/);
  await page.reload();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('Ask Relay executes the question without a second apply action', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'What do you want to see?' }).fill('Kevin Gausman splitter profile');
  await page.getByRole('button', { name: 'Ask Relay', exact: true }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('a natural location question opens the strike-zone sample and does not inherit an unrelated map mode', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations&mode=whiffs');
  await expect(page.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Where did Kevin Gausman locate his splitter against right-handed batters in 2024?');
  await input.press('Enter');
  const answer = page.locator('.home-answer-card');
  await expect(answer.getByRole('region', { name: 'Strike Zone' })).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Hide strike zone chart' })).toHaveCount(0);
  const lens = answer.getByRole('group', { name: 'Strike zone lens' });
  await expect(lens.getByLabel('Pitch type')).toHaveValue('FS');
  await expect(lens.getByLabel('Batter side')).toHaveValue('R');
  await expect(lens.getByLabel('Batter side')).toBeDisabled();
  await expect(answer.locator('.heatmap-canvas')).toHaveCount(0);
  await answer.getByRole('button', { name: 'Open Full Explorer' }).click();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Hide strike zone chart' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All Pitches', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/season=2024.*pitch_type=FS.*batter_hand=R/);
  await expect(page).not.toHaveURL(/mode=whiffs/);
});

test('an inline strike-zone answer only requests pitches and Explorer loads the other panels on open', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (['/pitches', '/pitches/heatmap', '/pitches/data-quality', '/pitches/summary'].includes(path)) requests.push(path);
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Where did Kevin Gausman locate his splitter against right-handed batters in 2024?');
  await input.press('Enter');
  const answer = page.locator('.home-answer-card');
  await expect(answer.getByRole('region', { name: 'Strike Zone' })).toBeVisible();
  expect(requests).toEqual(['/pitches']);
  await answer.getByRole('button', { name: 'Open Full Explorer' }).click();
  await expect(page.locator('#relay-pitch-heatmap canvas')).toBeVisible();
  await expect(page).toHaveURL(/season=2024.*pitch_type=FS.*batter_hand=R.*panel=strike_zone/);
  expect(requests.sort()).toEqual(['/pitches', '/pitches/data-quality', '/pitches/heatmap', '/pitches/summary']);
});

test('a failed initial Ask heatmap offers a retry without claiming there are no locations', async ({ page }) => {
  let attempts = 0;
  await page.route('**/pitches/heatmap?*', route => ++attempts === 1
    ? route.fulfill({ status: 503, json: { detail: 'Temporary failure' } })
    : route.continue());
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Kevin Gausman splitter heatmap 2025');
  await input.press('Enter');
  const answer = page.locator('.home-answer-card');
  const retry = answer.getByRole('button', { name: 'Retry pitch heatmap' });
  await expect(retry).toBeVisible();
  await expect(answer.getByText('No located pitches', { exact: false })).toHaveCount(0);
  await retry.click();
  await expect(answer.locator('canvas')).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('Ask heatmap recovery stays with its answer and retries the requested mode', async ({ page }) => {
  const firstQuestion = 'Kevin Gausman splitter heatmap 2025';
  const secondQuestion = 'Dylan Cease knuckle curve heatmap 2025';
  let fail = true;
  const requests: URLSearchParams[] = [];
  await page.route('**/pitches/heatmap?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('mode') === 'whiffs') {
      requests.push(params);
      if (fail) return route.fulfill({ status: 503, json: { detail: 'Temporary failure' } });
    }
    return route.continue();
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  for (const query of [firstQuestion, secondQuestion]) {
    await input.fill(query);
    await input.press('Enter');
    await expect(page.locator('.home-answer-card').filter({ hasText: query }).locator('canvas')).toHaveCount(1);
  }
  const first = page.locator('.home-answer-card').filter({ hasText: firstQuestion });
  const second = page.locator('.home-answer-card').filter({ hasText: secondQuestion });
  const secondPlot = second.getByRole('img', { name: 'Pitch location heatmap' });
  await secondPlot.press('Enter');
  const secondSelection = second.getByRole('region', { name: 'Selected heatmap area' });
  await expect(secondSelection).toBeVisible();
  await first.getByRole('button', { name: 'Whiffs', exact: true }).click();
  const retry = first.getByRole('button', { name: 'Retry pitch heatmap' });
  await expect(retry).toBeVisible();
  await expect(first.locator('canvas')).toHaveCount(1);
  await expect(secondSelection).toBeVisible();
  await expect(second.getByRole('button', { name: 'Retry pitch heatmap' })).toHaveCount(0);
  await expect(page.locator('.ask-relay-panel')).not.toContainText('temporarily unavailable');
  await first.getByRole('button', { name: 'Collapse answer' }).click();
  await first.getByRole('button', { name: 'Expand answer' }).click();
  fail = false;
  await retry.click();
  await expect(first.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(retry).toHaveCount(0);
  expect(requests.map(params => [params.get('pitch_type'), params.get('season')])).toEqual([['FS', '2025'], ['FS', '2025']]);
});

test('an inline movement comparison leaves the existing workspace alone and defers maps until opened', async ({ page }) => {
  await page.goto(compare);
  await expect(page.locator('.compare-result-header')).toContainText('Tarik Skubal');
  const originalUrl = page.url();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const request = page.waitForRequest(item => new URL(item.url()).pathname === '/compare/pitcher');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Compare Kevin Gausman 2024 vs 2025 movement');
  await input.press('Enter');
  expect(new URL((await request).url()).searchParams.get('include_heatmaps')).toBe('false');
  const answer = page.locator('.home-answer-card');
  await expect(answer.getByRole('img', { name: 'Pitch movement comparison chart' })).toBeVisible();
  const legend = answer.getByRole('group', { name: 'Movement period legend' });
  await expect(legend).toContainText('2024');
  await expect(legend).toContainText('2025');
  await expect(answer.getByRole('button', { name: 'Collapse movement diff chart' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await expect(page.locator('.compare-result-header')).toContainText('Tarik Skubal');
  await expect(page).toHaveURL(originalUrl);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const maps: URLSearchParams[] = [];
  const comparisons: string[] = [];
  page.on('request', item => {
    const url = new URL(item.url());
    if (url.pathname === '/pitches/heatmap') maps.push(url.searchParams);
    if (url.pathname === '/compare/pitcher') comparisons.push(url.pathname);
  });
  await answer.getByRole('button', { name: 'Open Full Compare' }).click();
  await expect(page.locator('#relay-compare-movement')).toBeFocused();
  await expect(page.locator('.compare-result-header')).toContainText('Kevin Gausman');
  await expect.poll(() => maps.length).toBe(2);
  expect(maps.map(params => params.get('pitcher_id'))).toEqual(['592332', '592332']);
  expect(comparisons).toEqual([]);
});

test('an Ask comparison table opens the actual pitch changes with the requested seasons', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Compare Tarik Skubal 2024 vs 2025 pitch table');
  await input.press('Enter');
  await expect(page).toHaveURL(/view=compare.*a_start=2024.*b_start=2025.*section=comparison_table/);
  await expect(page.getByRole('group', { name: 'Pitch-type changes' })).toBeFocused();
  await expect(page.locator('.comparison-table--compact tbody tr').first()).toBeVisible();
});

test('a paired Ask heatmap retries both samples and keeps its mode when opened in Compare', async ({ page }) => {
  let fail = true;
  const request = page.waitForRequest(item => new URL(item.url()).pathname === '/compare/pitcher');
  await page.route('**/pitches/heatmap?*', route => {
    const params = new URL(route.request().url()).searchParams;
    return fail && params.get('mode') === 'whiffs'
      ? route.fulfill({ status: 503, json: { detail: 'Temporary failure' } })
      : route.continue();
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Compare Tarik Skubal 2024 vs 2025 period heatmap');
  await input.press('Enter');
  expect(new URL((await request).url()).searchParams.get('include_heatmaps')).toBe('true');
  const answer = page.locator('.home-answer-card');
  await expect(answer.locator('canvas')).toHaveCount(2);
  await expect(answer.locator('.paired-heatmap-scope')).toContainText('Tarik Skubal');
  await answer.getByRole('button', { name: 'Whiffs', exact: true }).click();
  const retry = answer.getByRole('button', { name: 'Retry Heatmaps' });
  await expect(retry).toBeVisible();
  await expect(answer.locator('canvas')).toHaveCount(2);
  fail = false;
  await retry.click();
  await expect(answer.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await answer.getByRole('button', { name: 'Open Full Compare' }).click();
  await expect(page).toHaveURL(/mode=whiffs/);
  await expect(page).toHaveURL(/section=period_heatmaps/);
  await expect(page.locator('#relay-period-heatmaps')).toBeFocused();
});

test('an ambiguous question stays editable and is not saved as a successful search', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Compare Kevin Gausman and Dylan Cease');
  await input.press('Enter');
  await expect(page.getByRole('region', { name: 'Ask Relay' }).getByRole('status').filter({ hasText: 'one shared season' })).toBeVisible();
  await expect(input).toHaveValue('Compare Kevin Gausman and Dylan Cease');
  await expect(page.locator('.query-library')).toHaveCount(0);
  await input.fill('Kevin Gausman splitter profile');
  await input.press('Enter');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('Ask does not present a full season as a requested club stint', async ({ page }) => {
  await page.goto('/');
  const question = 'Show Kevin Gausman pitch movement for Toronto in 2026';
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill(question);
  await page.getByRole('button', { name: 'Ask Relay', exact: true }).click();
  await expect(page.getByText(/Ask recognized a pitching club.*In Teams, choose the club and season/)).toBeVisible();
  await expect(input).toHaveValue(question);
  await expect(page.getByRole('link', { name: 'Open Full Explorer' })).toHaveCount(0);
});

test('an understood question with no pitches offers recovery instead of an empty chart', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Gerrit Cole heatmap 2025');
  await input.press('Enter');
  await expect(page.getByText('No pitches matched this question.', { exact: true })).toBeVisible();
  await expect(page.locator('.query-library-button').filter({ hasText: 'Gerrit Cole heatmap 2025' })).toContainText('No data matched');
  await expect(page.locator('.home-answer-content canvas')).toHaveCount(0);
  const answer = page.locator('.home-answer-card');
  const history = page.getByRole('region', { name: 'Saved and recent questions' });
  expect((await answer.boundingBox())!.y).toBeLessThan((await history.boundingBox())!.y);
  await answer.getByRole('button', { name: 'Collapse answer' }).click();
  await expect(answer.getByRole('button', { name: 'Expand answer' })).toHaveAttribute('aria-expanded', 'false');
  await expect(answer.locator('.home-answer-content')).toBeHidden();
  await answer.getByRole('button', { name: 'Expand answer' }).click();
  await expect(answer.locator('.home-answer-content')).toBeVisible();
  await answer.getByRole('button', { name: 'Open Full Explorer' }).click();
  await expect(page.getByText('No pitches matched the applied search.', { exact: true })).toBeVisible();
  await expect(page.locator('.no-results-suggestions:visible')).toContainText('Try this instead');
  await page.goBack();
  await expect(input).toBeVisible();
  await page.reload();
  await expect(page.locator('.query-library-button').filter({ hasText: 'Gerrit Cole heatmap 2025' })).toContainText('No data matched');
  await input.fill('Gerrit Cole heatmap 2025');
  await input.press('Enter');
  await page.locator('.home-answer-content .suggestion-card').filter({ hasText: /Use 202/ }).first().click();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.no-results-suggestions:visible')).toHaveCount(0);
});

test('generic curveball profile resolves to the available knuckle curve', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Dylan+Cease&season=2025&pitch_type=CU%2CKC');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Knuckle Curve');
  await expect(page).toHaveURL(/pitch_type=KC/);
});

test('season changes keep an existing pitch and trend expansion closes', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('button', { name: '2024', exact: true }).click();
  await expect(page.locator('.profile-hero h3')).toContainText('2024');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('tab', { name: 'Tracking', exact: true }).click();
  await page.getByRole('button', { name: 'Expand Velocity trend chart' }).click();
  await expect(page.locator('.profile-trend-panel--large')).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Velocity trend chart' }).click();
  await expect(page.locator('.profile-trend-panel--large')).toHaveCount(0);
});

test('browser Back and Forward restore data, not just filters', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('link', { name: 'Open Explorer', exact: true }).click();
  await expect(page.locator('.collapsed-search-bar')).toContainText('2025');
  await expect(page.locator('.collapsed-search-bar')).toContainText('Splitter');
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
});

test('profile compares the last two games for the selected season and pitch', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByRole('button', { name: 'Compare last two games' }).click();
  await expect(page.locator('.compare-result-header')).toContainText('Kevin Gausman');
  const filters = new URL(page.url()).searchParams;
  expect(filters.get('pitch_type')).toBe('FS');
  expect(filters.get('a_start')).toMatch(/^2025-/);
  expect(filters.get('b_start')).toBe('2025-09-28');
  expect(filters.get('a_start')! < filters.get('b_start')!).toBe(true);
});

test('phone index offers direct actions, optional coverage and single-match Enter', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const pager = page.getByRole('group', { name: 'Pitcher index pagination' });
  await expect(pager).toBeVisible();
  const field = page.getByRole('searchbox', { name: 'Find a pitcher' });
  await field.fill('gausman');
  await expect(pager).toHaveCount(0);
  const action = page.getByRole('button', { name: 'Compare Kevin Gausman' });
  await expect(action).toBeVisible();
  const bounds = await action.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
  await page.getByLabel('Coverage columns').check();
  await expect(page.locator('.index-table').getByRole('columnheader', { name: /Latest game/ })).toBeVisible();
  await field.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Kevin Gausman');
});

test('a larger pitcher index pages the rendered rows without limiting search, sorting, or pins', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const roster: CachedPitchersResponse = await (await request.get('/pitchers')).json();
  const extras = Array.from({ length: 1200 }, (_, i) => ({
    ...roster.results[0], pitcher: 9000000 + i, player_name: `Fixture ${String(i).padStart(4, '0')}, Index`, pitch_count: 0,
  }));
  const count = roster.count + extras.length;
  const lastPage = Math.ceil(count / 25) - 1;
  const lastStart = lastPage * 25;
  const total = count.toLocaleString('en-US');
  await page.route('**/pitchers', route => route.fulfill({ json: { count, results: [...roster.results, ...extras] } }));
  await page.goto('/');
  const index = page.getByRole('region', { name: 'Pitcher index' });
  const pager = index.getByRole('group', { name: 'Pitcher index pagination' });
  const status = pager.getByRole('status');
  const pageSelect = pager.getByRole('combobox', { name: 'Pitcher index page' });
  const next = pager.getByRole('button', { name: 'Next pitcher page' });
  const rows = index.locator('tbody tr');
  await expect(rows).toHaveCount(25);
  await expect(status).toHaveText(`1-25 of ${total} matching pitchers`);
  await pageSelect.selectOption(String(lastPage - 1));
  await next.press('Enter');
  await expect(next).toBeFocused();
  await expect(next).toBeDisabled();
  await expect(status).toHaveText(`${lastStart + 1}-${count} of ${total} matching pitchers`);
  await expect(rows).toHaveCount(count - lastStart);
  const pin = rows.first().getByRole('checkbox');
  const pinnedName = await rows.first().locator('th button').innerText();
  await pin.check();
  await index.getByRole('button', { name: 'Pinned (1)' }).click();
  await expect(pager).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(pinnedName);
  await index.getByRole('button', { name: 'All pitchers' }).click();
  await expect(pageSelect).toHaveValue('0');
  await pageSelect.selectOption(String(lastPage));
  await page.setViewportSize({ width: 768, height: 900 });
  const wrapper = index.locator('.index-table-wrap');
  expect(await wrapper.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const pitches = index.getByRole('button', { name: 'Pitches', exact: true });
  await pitches.click();
  await pitches.click();
  await expect(pageSelect).toHaveValue('0');
  await expect(rows.first().locator('th')).not.toContainText('Fixture');
  await pageSelect.selectOption(String(lastPage));
  await page.setViewportSize({ width: 360, height: 800 });
  const filter = index.getByRole('searchbox', { name: 'Find a pitcher' });
  await filter.fill('ke gaus');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Kevin Gausman');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await filter.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Kevin Gausman');
});

test('empty results suggest a valid season and recover on click', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_name=Dylan+Cease&season=2030');
  await expect(page.getByText('Try this instead', { exact: true })).toBeVisible();
  await page.locator('.suggestion-card').filter({ hasText: /Use 202/ }).first().click();
  await expect(page.locator('.collapsed-search-bar')).toBeVisible();
  await expect(page.locator('.no-results-suggestions')).toHaveCount(0);
});

test('search results export all matching pitches as CSV', async ({ page }) => {
  await page.goto(explorer);
  await page.getByRole('tab', { name: 'Pitch Log' }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export All CSV' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('relay-pitches.csv');
  expect(await download.failure()).toBeNull();
});

test('comparison autoloads heatmaps and saved comparisons run immediately', async ({ page }) => {
  await page.goto(compare);
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await expect(page.getByText('Run a comparison to see location deltas', { exact: true })).toHaveCount(0);
  await page.locator('.matchup-save summary').click();
  await page.getByPlaceholder('Name this comparison').fill('Skubal season check');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  const response = page.waitForResponse((response) => response.url().includes('/compare') && response.request().method() === 'GET');
  await page.getByRole('button', { name: 'Skubal season check', exact: true }).click();
  expect((await response).ok()).toBeTruthy();
  await expect(page.locator('.compare-result-header')).toBeVisible();
});

test('combobox supports keyboard search and selection', async ({ page }) => {
  await page.goto('/?view=profile');
  const field = page.getByRole('combobox');
  await field.fill('Gau');
  await field.press('ArrowDown');
  await field.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Kevin Gausman');
  await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
});

test('only active analytics view mounts and theme persists', async ({ page }) => {
  await page.goto(profile);
  await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.profile-arsenal-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('invalid stored data does not prevent the workspace from loading', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('relay.recentQueries', '{"unexpected":true}');
    localStorage.setItem('relay.savedQueries', '[null, {"id":1}]');
    localStorage.setItem('relay.savedComparisons', '{}');
    localStorage.setItem('relay.pinnedPitchers', '[null,"bad",{}]');
    localStorage.setItem('relay.pitchExplorer.columns.v1', '{"bad":true}');
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Research desk' })).toBeVisible();
  await expect(page.locator('.status-pill--connected')).toBeAttached();
});

test('pitcher index searches, sorts, pins locally and opens real analyses', async ({ page }) => {
  const roster = page.waitForResponse(response => new URL(response.url()).pathname === '/pitchers');
  await page.goto('/');
  const { count, results }: CachedPitchersResponse = await (await roster).json();
  expect(count).toBeGreaterThanOrEqual(400);
  expect(new Set(results.map(row => row.pitcher)).size).toBe(count);
  await expect(page.locator('.index-table tbody tr')).toHaveCount(25);
  await expect(page.getByRole('group', { name: 'Pitcher index pagination' }).getByRole('status'))
    .toHaveText(`1-25 of ${count.toLocaleString('en-US')} matching pitchers`);
  const search = page.getByRole('searchbox', { name: 'Find a pitcher', exact: true });
  await search.fill('Kevin Gausman');
  await page.getByRole('checkbox', { name: 'Pin Kevin Gausman', exact: true }).check();
  await search.clear();
  await page.getByRole('button', { name: 'Pinned (1)', exact: true }).click();
  await expect(page.locator('.index-table tbody tr')).toHaveCount(1);
  await page.reload();
  await search.fill('Kevin Gausman');
  await expect(page.getByRole('checkbox', { name: 'Pin Kevin Gausman', exact: true })).toBeChecked();
  await search.fill('cease');
  await expect(page.locator('.index-table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Explore Dylan Cease', exact: true }).click();
  await expect(page.locator('.explorer-search-bar')).toContainText('Dylan Cease');
});

test('research table remembers visible columns without changing full CSV export', async ({ page }) => {
  await page.goto(explorer + '&tab=log');
  const table = page.getByRole('table', { name: 'Pitch results', exact: true });
  await expect(table).toBeVisible();
  await page.locator('.column-picker summary').click();
  await page.locator('.column-picker').getByRole('checkbox', { name: 'Spin (rpm)', exact: true }).uncheck();
  await expect(table.getByRole('columnheader', { name: /Spin/ })).toHaveCount(0);
  await page.reload();
  await expect(table.getByRole('columnheader', { name: /Spin/ })).toHaveCount(0);
  await table.getByRole('button', { name: /Velocity/ }).click();
  await expect(table.locator('th[aria-sort]')).not.toHaveCount(0);
});

test('data coverage reports measured samples and shares pitcher pins with Home', async ({ page }) => {
  await page.goto('/?view=data');
  const completeness = page.getByRole('table', { name: 'Field completeness' });
  await expect(completeness.getByRole('row', { name: /batted.ball/i })).toContainText('balls in play');
  await expect(completeness.getByRole('columnheader', { name: 'Missing' })).toBeVisible();
  await page.getByRole('region', { name: 'Pitcher index' }).getByRole('searchbox').fill('Kevin Gausman');
  await page.getByRole('checkbox', { name: 'Pin Kevin Gausman', exact: true }).check();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Pinned (1)', exact: true }).click();
  const index = page.getByRole('region', { name: 'Pitcher index', exact: true });
  await expect(index.getByRole('checkbox', { name: 'Pin Kevin Gausman', exact: true })).toBeChecked();
  await expect(index.getByRole('row')).toHaveCount(2);
});

test('profile analysis tabs preserve pitch and disclose rate methodology', async ({ page }) => {
  await page.goto(profile);
  await page.getByRole('tab', { name: 'Outcomes', exact: true }).click();
  const month = page.getByRole('group', { name: 'Selected pitch trend interval' }).getByRole('button', { name: 'Month', exact: true });
  await month.click();
  await page.reload();
  await expect(page.getByRole('tabpanel', { name: 'Outcomes', exact: true })).toBeVisible();
  await expect(month).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.getByText('Data & methodology', { exact: true }).click();
  await expect(page.locator('.methodology')).toContainText('not swings');
  await expect(page.getByRole('tabpanel', { name: 'Shape', exact: true })).toBeHidden();
});

test('Compare and club trends explain the same rates as the site-wide methodology', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare);
  const summary = page.getByText('Sample & rate notes', { exact: true });
  await summary.press('Enter');
  const notes = summary.locator('..');
  await expect(notes).toContainText('all pitches, not swings');
  await expect(notes).toContainText('Excludes missed bunts');
  await expect(notes).toContainText('both plate location coordinates');
  await page.getByText('Data & methodology', { exact: true }).press('Enter');
  for (const paragraph of (await notes.locator('p').allTextContents()).slice(1)) {
    await expect(page.locator('.methodology')).toContainText(paragraph);
  }
  await page.goto('/?view=teams&team=PHI&season=2025');
  const months = page.getByRole('region', { name: 'Monthly pitching' });
  await months.getByRole('button', { name: 'Whiffs / pitch' }).press('Enter');
  await expect(months).toContainText('all pitches, not swings');
  await months.getByRole('button', { name: 'Strike events / pitch' }).press('Enter');
  await expect(months).toContainText('Excludes missed bunts');
});

test('Explorer and Data Coverage display the same precision for the same completeness rates', async ({ page }) => {
  const metric = { key: 'spin', label: 'Spin', fields: ['release_spin_rate'], denominator: 'all_pitches', denominator_count: 2000, available_count: 1999, missing_count: 1, available_rate: .9995, missing_rate: .0005, missing_fields: [] };
  await page.route('**/pitches/data-quality?*', route => route.fulfill({ json: { pitch_count: 2000, metrics: [metric] } }));
  await page.route('**/cache/metadata', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.data_quality.metrics = [metric];
    await route.fulfill({ response, json: data });
  });
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025');
  const quality = page.locator('#relay-data-quality');
  await quality.getByRole('button', { name: 'Expand data quality' }).click();
  await expect(quality.getByText('>99.9%', { exact: true })).toBeVisible();
  await expect(quality.getByText('<0.1% missing', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /^Data coverage/ }).click();
  const coverage = page.getByRole('table', { name: 'Field completeness' });
  await expect(coverage.getByRole('row', { name: /^Spin/ })).toContainText('1,999 (>99.9%)');
  await expect(coverage.getByRole('row', { name: /^Spin/ })).toContainText('1 (<0.1%)');
});

test('table presets expose contact metrics and preserve custom choices', async ({ page }) => {
  await page.goto(explorer + '&tab=log');
  const table = page.getByRole('table', { name: 'Pitch results', exact: true });
  const preset = page.getByRole('combobox', { name: 'Pitch table columns', exact: true });
  await expect(preset).toHaveValue('pitch');
  await expect(table.getByRole('columnheader', { name: /xBA/ })).toHaveCount(0);
  await preset.selectOption('contact');
  await expect(table.getByRole('columnheader', { name: /xBA/ })).toHaveCount(1);
  await expect(table.getByRole('columnheader', { name: /Velocity/ })).toHaveCount(0);
  await page.reload();
  await expect(preset).toHaveValue('contact');
  await preset.selectOption('all');
  await expect(table.getByRole('columnheader')).toHaveCount(18);
  await page.locator('.column-picker summary').click();
  await page.locator('.column-picker').getByRole('checkbox', { name: 'Batter', exact: true }).uncheck();
  await expect(preset).toHaveValue('custom');
});

test('HB values and sorting agree with pitcher-view Statcast movement', async ({ page, request }) => {
  const response = await request.get('/pitches?pitcher_id=656302&season=2025&pitch_type=KC&limit=500');
  expect(response.ok()).toBeTruthy();
  const raw = await response.json();
  const values = raw.results.map((pitch: { pfx_x: number }) => -12 * pitch.pfx_x);
  await page.goto(explorer + '&tab=log');
  const table = page.getByRole('table', { name: 'Pitch results', exact: true });
  await expect(table).toBeVisible();
  const labels = await table.locator('thead th').allTextContents();
  const column = labels.findIndex((label) => label.includes('HB (in)'));
  expect(column).toBeGreaterThan(0);
  await table.getByRole('button', { name: 'Sort by HB (in)', exact: true }).click();
  await expect(table.locator('tbody tr').first().locator('td').nth(column)).toHaveText(Math.min(...values).toFixed(1));
  await table.getByRole('button', { name: 'Sort by HB (in)', exact: true }).click();
  await expect(table.locator('tbody tr').first().locator('td').nth(column)).toHaveText(Math.max(...values).toFixed(1));
});

test('comparison HB matches chart perspective and avoids tiny-sample highlights', async ({ page }) => {
  const loaded = page.waitForResponse((response) => new URL(response.url()).pathname === '/compare/pitcher' && response.ok());
  await page.goto(compare);
  const comparison = await (await loaded).json();
  const expected = -comparison.deltas.average_horizontal_break.CH;
  await page.getByRole('group', { name: 'Pitch change columns' }).getByRole('button', { name: 'Shape' }).click();
  const row = page.locator('.comparison-table tbody tr').filter({ has: page.getByRole('button', { name: 'Changeup', exact: true }) });
  await expect(row.locator('td').first()).toHaveText(`${expected >= 0 ? '+' : ''}${expected.toFixed(1)}`);
  await expect(page.locator('.movement-mover-callout')).not.toContainText('Splitter');
  await expect(page.locator('.compare-context')).toContainText('Low sample (1-9 pitches): Splitter');
  await page.getByRole('button', { name: 'Expand period tables', exact: true }).click();
  await page.getByRole('group', { name: 'Period table columns' }).getByRole('button', { name: 'Shape' }).click();
  const periodRow = page.locator('.period-metric-panel .mini-table').first().locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: 'Changeup' }) });
  await expect(periodRow.locator('td').nth(2)).toHaveText((-comparison.period_a.metrics.average_horizontal_break.CH).toFixed(1));
  const changeup = page.getByRole('group', { name: 'Inspect pitch type' }).getByRole('button', { name: 'Changeup', exact: true });
  await changeup.focus();
  await expect(page.locator('.movement-readout')).toContainText('Changeup');
  await changeup.press('Enter');
  await expect(changeup).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Changeup', exact: true })).toContainText(`${comparison.deltas.average_arm_angle.CH.toFixed(1)} deg`);
});

test('trend keyboard navigation changes readout and heatmap canvas is painted', async ({ page }) => {
  await page.goto(profile);
  await page.getByRole('tab', { name: 'Tracking', exact: true }).click();
  const trend = page.locator('.profile-trend-chart').first();
  await trend.focus();
  await trend.press('Home');
  await expect(page.locator('.profile-trend-stat').first()).toContainText('Mar 28, 2025');
  await trend.press('End');
  await expect(page.locator('.profile-trend-stat').first()).toContainText('Sep 28, 2025');
  await page.goto(explorer);
  await page.getByRole('tab', { name: 'Locations' }).click();
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const colors = await canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext('2d')!;
    const pixels = context.getImageData(0, 0, element.width, element.height).data;
    const unique = new Set<number>();
    for (let index = 0; index < pixels.length; index += 64) unique.add(pixels[index] * 65536 + pixels[index + 1] * 256 + pixels[index + 2]);
    return unique.size;
  });
  expect(colors).toBeGreaterThan(20);
  const heatmap = page.getByRole('img', { name: 'Pitch location heatmap', exact: true });
  await heatmap.focus();
  await heatmap.press('Enter');
  await expect(page.locator('.heatmap-selection-panel')).toBeVisible();
  await heatmap.press('Escape');
  await expect(page.locator('.heatmap-selection-panel')).toHaveCount(0);
});

for (const width of [320, 360, 768, 1280]) {
  test(`all pages fit ${width}px and report no JavaScript errors`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const route of workspaceRoutes) {
      await page.goto(route);
      await expect(page.locator('.status-pill--connected')).toBeAttached();
      await waitForWorkspace(page, route);
      if (route === compare) {
        await expect(page.locator('.compare-result-header')).toBeVisible();
        await expect.poll(() => page.locator('.compare-context .table-wrap').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      }
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

for (const theme of ['light', 'dark']) {
  test(`primary pages meet automated accessibility checks in ${theme} mode`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('relay.theme', theme), theme);
    for (const route of workspaceRoutes) {
      await page.goto(route);
      await waitForWorkspace(page, route);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})));
      });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((item) => ({ id: item.id, nodes: item.nodes.slice(0, 3).map((node) => node.target), count: item.nodes.length })), route).toEqual([]);
    }
  });
}
