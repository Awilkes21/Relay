import { expect, test } from '@playwright/test';

const explorer = '/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&limit=50';

test('pitcher index preserves gaps and the dataset scale while filtering', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Find a pitcher' });
  await search.fill('Cole');
  await expect(page.getByRole('button', { name: 'Gerrit Cole', exact: true })).toBeVisible();
  const row = page.locator('.index-table tbody tr').filter({ hasText: 'Gerrit Cole' });
  const year = row.getByRole('link', { name: 'Gerrit Cole, 2024 profile' });
  await expect(year).toHaveAttribute('href', /view=profile.*pitcher_id=543037.*season=2024/);
  await expect(row.getByTitle('No data for 2025')).toHaveText('-');
  await expect(row.getByRole('link', { name: /2025/ })).toHaveCount(0);
  const scale = () => row.locator('.index-volume i').evaluate(el => el.style.width);
  const before = await scale();
  expect(parseFloat(before)).toBeLessThan(100);
  await search.fill('Gerrit Cole');
  await expect(page.locator('.index-table tbody tr')).toHaveCount(1);
  expect(await scale()).toEqual(before);
  await year.press('Enter');
  await expect(page).toHaveURL(/view=profile.*season=2024/);
  await expect(page.locator('.profile-arsenal-row.is-active')).toBeVisible();
});

test('latest season shortcuts honor pins in both empty research views', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Find a pitcher' }).fill('Gerrit Cole');
  await page.getByLabel('Pin Gerrit Cole').check();
  for (const view of ['profile', 'explorer']) {
    await page.goto('/?view=' + view);
    const shortcut = page.getByRole('region', { name: 'Latest available seasons' }).getByRole('button').first();
    await expect(shortcut).toContainText('Gerrit Cole');
    const year = await shortcut.locator('span').innerText();
    await shortcut.press('Enter');
    await expect(page.locator(view === 'profile' ? '.profile-arsenal-row.is-active' : '.explorer-search-bar')).toBeVisible();
    const params = new URL(page.url()).searchParams;
    expect(params.get('pitcher_id')).toBe('543037');
    expect(params.get('season')).toBe(year);
  }
});

test('mobile arsenal reports all matches while movement summarizes just its plotted sample', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/pitches');
  await page.goto(explorer);
  const { count, total_count } = await (await response).json();
  expect(count).toBe(50);
  expect(total_count).toBeGreaterThan(count);
  const region = page.getByRole('region', { name: 'Arsenal summary metrics' });
  await expect(region.getByText('Velo (mph)', { exact: true }).last()).toBeVisible();
  expect(await region.evaluate(el => el.scrollWidth)).toEqual(await region.evaluate(el => el.clientWidth));
  const summary = region.locator('tbody tr td:first-of-type');
  expect(await summary.evaluateAll(cells => cells.reduce((n, c) =>
    n + Number(c.lastChild?.textContent?.replaceAll(',', '')), 0))).toBe(total_count);
  await page.getByRole('tab', { name: 'Movement' }).click();
  await expect(page.locator('.movement-plot-frame .pitch-point')).toHaveCount(count);
  const groupCounts = await page.locator('.movement-averages tbody tr td:first-of-type').allTextContents();
  expect(groupCounts.reduce((n, value) => n + Number(value), 0)).toBe(count);
});

test('inspecting a location keeps both plots aligned and preserves the map population', async ({ page }) => {
  await page.goto(explorer + '&tab=locations');
  const plot = page.getByRole('img', { name: 'Strike zone pitch location scatter plot' });
  const scope = page.locator('.map-scope');
  await expect(scope).toContainText('Most frequent');
  await expect(scope).not.toContainText('Mean velocity');
  const initial = await scope.innerText();
  await page.evaluate(() => document.fonts.ready);
  const dimensions = () => page.locator('.explorer-locations .strike-zone-frame').evaluateAll(els =>
    els.map(el => [el.clientWidth, el.clientHeight, el.getBoundingClientRect().top + window.scrollY]));
  const before = await dimensions();
  expect(before).toHaveLength(2);
  expect(before[0][2]).toBeCloseTo(before[1][2], 0);
  await plot.press('Enter');
  await expect(page.locator('.zone-inspection .selection-panel')).toBeVisible();
  expect(await dimensions()).toEqual(before);
  expect(await scope.innerText()).toEqual(initial);
});

test('a single pitch type keeps its heatmap velocity', async ({ page }) => {
  await page.goto(explorer + '&tab=locations&pitch_type=FS');
  const scope = page.locator('.map-scope');
  await expect(scope).toContainText('Splitter');
  await expect(scope).toContainText(/Mean velocity.*mph/);
});
