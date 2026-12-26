import { test, expect } from '@playwright/test';

test('filter options are requested only for a pitcher in an active research form', async ({ page }) => {
  const options: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/pitch-options') options.push(url.searchParams.get('pitcher_id') ?? 'unscoped');
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Pitch Explorer', exact: true }).click();
  await page.getByRole('link', { name: 'Pitcher Profile', exact: true }).click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Find a pitcher' }).fill('Zack Wheeler');
  await page.getByRole('button', { name: 'Explore Zack Wheeler' }).click();
  await expect.poll(() => options).toEqual(['554430']);
  await page.getByRole('button', { name: 'Edit Search' }).click();
  await expect(page.locator('select[name=season] option[value="2025"]')).toHaveCount(1);
});

const explorer = '/?view=explorer&pitcher_name=Kevin+Gausman&season=2025';
const log = explorer + '&tab=log';

test('location panel jumps are shareable without changing the applied search', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(explorer + '&tab=locations');
  const nav = page.getByRole('navigation', { name: 'Location charts' });
  await nav.getByRole('button', { name: 'Strike zone' }).click();
  await expect(page.getByRole('group', { name: 'Strike zone panel' })).toBeFocused();
  await expect(page).toHaveURL(/tab=locations&panel=strike_zone/);
  await page.getByRole('button', { name: 'Location charts', exact: true }).click();
  await expect(nav).toBeFocused();
  await page.getByRole('button', { name: 'Copy Link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const copy = await context.newPage();
  try {
    const applied = copy.waitForRequest(r => new URL(r.url()).pathname === '/pitches');
    await copy.goto(url);
    expect(new URL((await applied).url()).searchParams.has('panel')).toBe(false);
    await expect(copy.getByRole('group', { name: 'Strike zone panel' })).toBeFocused();
    await expect(copy.getByRole('navigation', { name: 'Location charts' }).getByRole('button', { name: 'Strike zone' })).toHaveAttribute('aria-current', 'location');
  } finally { await copy.close(); }
  await nav.getByRole('button', { name: 'Pitch heatmap' }).click();
  await expect(page.getByRole('group', { name: 'Pitch heatmap panel' })).toBeFocused();
  await expect(page).toHaveURL(/panel=heatmap/);
  await page.getByRole('tab', { name: 'Pitch Log' }).click();
  await expect(page).not.toHaveURL(/panel=/);
});

test('the applied Explorer scope opens the right profile and Back restores the exact tab', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&start_date=2024-04-01&end_date=2024-06-01&pitch_type=FS&tab=locations&mode=whiffs');
  const bar = page.locator('.explorer-search-bar');
  const profile = bar.getByRole('link', { name: 'Open Pitcher Profile' });
  await expect(profile).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await bar.getByRole('button', { name: 'Edit Search' }).click();
  await page.locator('input[name=end_date]').fill('2025-06-01');
  await page.locator('input[name=start_date]').fill('2025-04-01');
  await expect(page.getByText('Unapplied changes')).toBeVisible();
  await profile.click();
  await expect(page).toHaveURL(/view=profile.*season=2024.*pitch_type=FS/);
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await page.goBack();
  await expect(page).toHaveURL(/start_date=2024-04-01.*end_date=2024-06-01/);
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('applied Explorer restrictions stay visible and open the club for the selected year', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const path = '/?view=explorer&pitcher_id=592332&team=TOR&pitch_type=FS&count=0-2&location_filter=zone';
  await page.goto(path + '&start_date=2024-04-01&end_date=2024-06-01');
  const bar = page.locator('.explorer-search-bar');
  const club = bar.getByRole('link', { name: 'Toronto Blue Jays (2024 season)' });
  const restrictions = bar.getByRole('list', { name: 'Applied pitch restrictions' });
  await expect(bar).toContainText('3 pitches');
  await expect(restrictions.getByRole('listitem')).toHaveText(['Count: 0-2', 'Pitch Location: In Zone']);
  await expect(club).toHaveAttribute('href', '?view=teams&team=TOR&season=2024');
  await bar.getByRole('button', { name: 'Edit Search' }).click();
  await page.getByRole('button', { name: 'Pitch Location: In Zone' }).click();
  await expect(restrictions).toContainText('Pitch Location: In Zone');
  await club.click();
  await expect(page.getByRole('combobox', { name: 'Team season' })).toHaveValue('2024');
  const { summary } = await (await request.get('/teams/TOR?season=2024')).json();
  expect(summary.pitch_count).toBeGreaterThan(2868);
  await expect(page.locator('.team-summary dd').first()).toHaveText(summary.pitch_count.toLocaleString('en-US'));
  await page.goBack();
  await expect(bar).toContainText('3 pitches');
  await expect(restrictions).toContainText('Pitch Location: In Zone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  await page.goto(path + '&start_date=2024-04-01&end_date=2025-06-01');
  await expect(bar).toContainText('Toronto Blue Jays');
  await expect(bar.getByRole('link', { name: /Toronto Blue Jays/ })).toHaveCount(0);
  await page.goto(path + '&season=2024&start_date=2024-04-01&end_date=2024-06-01');
  await expect(bar).toContainText('April 1, 2024 - June 1, 2024');
  await expect(bar.getByRole('link', { name: 'Toronto Blue Jays', exact: true }))
    .toHaveAttribute('href', '?view=teams&team=TOR&season=2024');
});

test('draft edits do not change the result, link, or export until applied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(log);
  const table = page.locator('.table-disclosure-bar strong').first();
  await expect(table).toHaveText('Showing 500 of 3,030 pitches');
  await page.getByRole('button', { name: 'Edit Search' }).click();
  const season = page.locator('select[name=season]');
  await season.selectOption('2024');
  await expect(page.getByText('Unapplied changes')).toBeVisible();
  await expect(page.locator('.collapsed-search-bar')).toContainText('2025');
  await expect(page).toHaveURL(/season=2025/);
  await page.getByRole('button', { name: 'Copy Link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('season=2025');
  const exportRequest = page.waitForRequest(r => new URL(r.url()).pathname === '/pitches/export');
  await page.getByRole('button', { name: 'Export All CSV' }).first().click();
  expect(new URL((await exportRequest).url()).searchParams.get('season')).toBe('2025');

  await page.getByRole('button', { name: 'Discard edits' }).click();
  await expect(season).toHaveValue('2025');
  await season.selectOption('2024');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Unapplied changes')).toHaveCount(0);
  await expect(page).toHaveURL(/season=2024/);
  await expect(table).toHaveText('Showing 500 of 2,868 pitches');
  await page.reload();
  await expect(table).toHaveText('Showing 500 of 2,868 pitches');
});

test('latest heatmap mode wins even when the previous response is delayed', async ({ page, request }) => {
  let releaseWhiffs!: () => void;
  const delayed = new Promise<void>(resolve => { releaseWhiffs = resolve; });
  let whiffsIntercepted!: () => void;
  const intercepted = new Promise<void>(resolve => { whiffsIntercepted = resolve; });
  await page.route('**/pitches/heatmap?*', async route => {
    if (new URL(route.request().url()).searchParams.get('mode') !== 'whiffs') return route.continue();
    whiffsIntercepted();
    await delayed;
    await route.continue().catch(() => {}); // The request may have already been cancelled.
  });
  const result = await request.get('/pitches/heatmap?pitcher_id=592332&season=2025&mode=in_zone');
  const count = (await result.json()).total_count.toLocaleString('en-US');
  await page.goto(explorer + '&tab=locations');
  const chart = page.locator('#relay-pitch-heatmap');
  try {
    await chart.getByRole('button', { name: 'Whiffs', exact: true }).click();
    await intercepted;
    await chart.getByRole('button', { name: 'In Zone', exact: true }).click();
    await expect(chart).toContainText(count + ' located pitches | in zone');
  } finally {
    releaseWhiffs();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await expect(chart.getByRole('button', { name: 'In Zone', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toContainText(count + ' located pitches | in zone');
});

test('a failed Explorer mode keeps the applied map, linked scope, and keyboard selection until retry', async ({ page }) => {
  let attempts = 0;
  await page.route('**/pitches/heatmap?*', route => {
    if (new URL(route.request().url()).searchParams.get('mode') === 'whiffs' && ++attempts === 1) {
      return route.fulfill({ status: 503 });
    }
    return route.continue();
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(explorer + '&tab=locations&panel=heatmap');
  const chart = page.locator('#relay-pitch-heatmap');
  const plot = chart.getByRole('img', { name: 'Pitch location heatmap' });
  await expect(plot).toBeVisible();
  await plot.press('Enter');
  const originalSelection = chart.getByRole('region', { name: 'Selected heatmap area' });
  await expect(originalSelection).toBeVisible();
  await chart.getByRole('button', { name: 'Whiffs', exact: true }).press('Enter');
  await expect(chart).toContainText('Could not load Whiffs. Still showing All Pitches.');
  await expect(originalSelection).toBeVisible();
  await expect(page).not.toHaveURL(/mode=whiffs/);
  await expect(chart.getByRole('group', { name: 'Heatmap color scale' })).toBeVisible();
  await chart.getByRole('button', { name: 'Retry pitch heatmap' }).press('Enter');
  await expect(chart.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/mode=whiffs.*panel=heatmap/);
  await expect(originalSelection).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('the table and sample charts render before a slow heatmap, which can fail and be retried', async ({ page }) => {
  let releaseError!: () => void;
  const pending = new Promise<void>(resolve => { releaseError = resolve; });
  let attempts = 0;
  await page.route('**/pitches/heatmap?*', async route => {
    if (++attempts > 1) return route.continue();
    await pending;
    await route.fulfill({ status: 503, json: { detail: 'Temporary heatmap failure' } });
  });
  await page.goto(log);
  try {
    await expect(page.locator('.table-disclosure-bar')).toContainText('Showing 500 of 3,030 pitches');
    await page.getByRole('tab', { name: 'Movement' }).click();
    await expect(page.locator('#relay-movement')).toContainText('Latest: 500 of 3,030 matching pitches');
    await page.getByRole('tab', { name: 'Locations' }).click();
    await expect(page.locator('#relay-strike-zone')).toContainText('Latest: 500 of 3,030 matching pitches');
    await expect(page.locator('#relay-pitch-heatmap')).toContainText('Loading...');
    await expect(page.locator('#relay-pitch-heatmap .heatmap-placeholder')).toBeVisible();
    await expect(page.locator('#relay-pitch-heatmap')).not.toContainText('No located pitches');
  } finally {
    releaseError();
  }
  await page.getByRole('button', { name: 'Retry pitch heatmap' }).click();
  await expect(page.locator('#relay-pitch-heatmap')).toContainText('All matching locations for this mode');
  await expect(page.getByRole('button', { name: 'Retry pitch heatmap' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Pitch Log' }).click();
  await expect(page.locator('.table-disclosure-bar')).toBeVisible();
});

test('a successful zero-location response does not draw an empty plot or scale', async ({ page }) => {
  await page.route('**/pitches/heatmap?*', async route => {
    const response = await route.fetch();
    const result = await response.json();
    await route.fulfill({ response, json: { ...result, total_count: 0, cells: [] } });
  });
  await page.goto(explorer + '&tab=locations');
  const chart = page.locator('#relay-pitch-heatmap');
  await expect(chart.getByText('No located pitches for this heatmap.')).toBeVisible();
  await expect(chart.locator('canvas')).toHaveCount(0);
  await expect(chart.getByRole('group', { name: 'Heatmap color scale' })).toHaveCount(0);
  await expect(chart.getByRole('button', { name: 'Retry pitch heatmap' })).toHaveCount(0);
});

test('a delayed Ask Relay result respects navigation and stays available on Home', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/query', async route => {
    await pending;
    await route.continue();
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Kevin Gausman splitter profile');
  await input.press('Enter');
  try {
    await expect(page.getByRole('button', { name: 'Working...' })).toBeVisible();
    await page.getByRole('link', { name: 'Pitch Explorer', exact: true }).click();
    await expect(page).toHaveURL(/view=explorer/);
  } finally {
    release();
  }
  await page.unrouteAll({ behavior: 'wait' });
  await expect(page).toHaveURL(/view=explorer/);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByText('Your question is ready.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Open Pitcher Profile', exact: true }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
});

test('Pitch Log paginates the sorted sample and the compact preset fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto(log);
  const table = page.getByRole('table', { name: 'Pitch results' });
  await expect(table.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rows 51-100 of 500' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Pitch log page' }).selectOption('9');
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Pitch table columns' }).selectOption('compact');
  await expect(table.getByRole('columnheader')).toHaveCount(4);
  const scroller = page.getByRole('region', { name: 'Pitch research results' });
  expect(await scroller.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await table.getByRole('button', { name: 'Sort by Velocity (mph)' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rows 1-50 of 500' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export All CSV' }).click();
  expect((await download).suggestedFilename()).toBe('relay-pitches.csv');
});

for (const width of [320, 712]) {
  test(`Pitch Log keeps focused sort controls clear of pinned columns at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto(log);
    await page.getByRole('combobox', { name: 'Pitch table columns' }).selectOption('all');
    const table = page.getByRole('table', { name: 'Pitch results' });
    const buttons = table.getByRole('columnheader').getByRole('button');
    await expect(buttons).toHaveCount(18);
    await buttons.first().focus();

    async function expectVisibleSort(index: number) {
      const button = buttons.nth(index);
      await expect(button).toBeFocused();
      expect(await button.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [rect.left + 1, rect.right - 1].every(x => el.contains(document.elementFromPoint(x, rect.top + rect.height / 2)));
      }), await button.innerText()).toBe(true);
    }

    for (let i = 1; i < 18; i++) {
      await page.keyboard.press('Tab');
      await expectVisibleSort(i);
    }
    for (let i = 16; i >= 0; i--) {
      await page.keyboard.press('Shift+Tab');
      await expectVisibleSort(i);
    }
  });
}
