import { test, expect } from '@playwright/test';

test('scatter plots have one keyboard stop and expose pitch inspection without pointer access', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&tab=movement');
  for (const [tab, name] of [['Movement', 'Pitch movement scatter plot'], ['Locations', 'Strike zone pitch location scatter plot']]) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    const plot = page.getByRole('img', { name, exact: true });
    await expect(plot).toHaveAttribute('tabindex', '0');
    await expect(plot.locator('[tabindex]')).toHaveCount(0);
    const chart = plot.locator('../..');
    const readout = chart.locator('.scatter-keyboard-readout');
    await plot.focus();
    await expect(readout).toContainText(/Pitch 1 of \d+/);
    await plot.press('ArrowRight');
    await expect(readout).toContainText(/Pitch 2 of \d+/);
    await expect(plot.locator('.scatter-inspection-ring')).toHaveCount(1);
    await expect(plot.locator('.chart-tooltip')).toHaveCount(0);
    await expect(chart.locator('.scatter-readout')).toContainText('mph');
    await plot.press('Enter');
    await expect(readout).toContainText('Selected.');
    await plot.press('Escape');
    await expect(readout).not.toContainText('Selected.');
    await plot.press('Tab');
    await expect(plot).not.toBeFocused();
    await expect(readout).toBeEmpty();
  }
});

test('a scatter plot with no measurable points does not add a Tab stop', async ({ page }) => {
  await page.route('**/pitches?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.results = body.results.map(pitch => ({ ...pitch, pfx_x: null, pfx_z: null, plate_x: null, plate_z: null }));
    await route.fulfill({ response, json: body });
  });
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&tab=movement');
  await expect(page.getByText('No movement values to plot.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Pitch movement scatter plot' })).not.toHaveAttribute('tabindex');
  await page.getByRole('tab', { name: 'Locations', exact: true }).click();
  await expect(page.getByText('No pitch locations match these chart filters.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Strike zone pitch location scatter plot' })).not.toHaveAttribute('tabindex');
});

test('Explorer tabs use the applied search and support keyboard navigation and reload', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await expect(tab('Overview')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Arsenal Summary' })).toBeVisible();
  await tab('Overview').press('ArrowRight');
  await expect(tab('Locations')).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Pitch Heatmap' })).toBeVisible();
  await expect(page).toHaveURL(/season=2025.*tab=locations/);
  await tab('Locations').press('ArrowRight');
  await expect(tab('Movement')).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Movement' })).toBeVisible();
  await page.reload();
  await expect(tab('Movement')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.explorer-search-bar')).toContainText('Kevin Gausman | 2025');
  await expect(page.getByRole('table', { name: 'Pitch results' })).toHaveCount(0);
});

test('a Home example opens the relevant Explorer tab', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Where does Gausman locate his splitter/ }).click();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/pitch_type=FS.*tab=locations/);
  await expect(page.locator('#relay-pitch-heatmap canvas')).toBeVisible();
});

test('mobile arsenal fits the viewport and exposes selected pitch metrics and trends', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto('/?view=profile&pitcher_name=Kevin+Gausman&season=2025');
  const arsenal = page.locator('.profile-arsenal-table');
  await expect(arsenal.getByRole('columnheader')).toHaveCount(3);
  await expect(arsenal.getByRole('columnheader', { name: 'Sort by Velo (mph)' })).toBeVisible();
  const wrap = page.locator('.profile-arsenal .table-wrap');
  expect(await wrap.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(arsenal.getByRole('row').nth(1)).toBeInViewport();
  await arsenal.getByRole('button', { name: 'Splitter (FS)', exact: true }).click();
  const detail = page.locator('.profile-arsenal-detail');
  await expect(detail.getByRole('heading')).toHaveText('Splitter (FS)');
  await expect(detail).toContainText('Spin (rpm)');
  await expect(detail).toContainText('1692');
  await detail.getByRole('button', { name: 'Pitch trends' }).click();
  await expect(page.locator('#profile-pitch-trends')).toBeFocused();
});

test('profile trends use calendar spacing and announce keyboard inspection', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS');
  await page.getByRole('tab', { name: 'Tracking', exact: true }).click();
  const chart = page.locator('.profile-trend-chart').first();
  const points = await chart.locator('circle.profile-trend-point').evaluateAll(nodes => nodes.map(node => ({
    x: Number(node.getAttribute('cx')),
    date: Date.parse(node.querySelector('title')?.textContent?.split(':')[0] ?? ''),
  })));
  expect(points.length).toBeGreaterThan(10);
  const first = points[0];
  const last = points.at(-1)!;
  const actual = points.map(point => (point.x - first.x) / (last.x - first.x));
  for (const [index, point] of points.entries()) {
    expect(actual[index]).toBeCloseTo((point.date - first.date) / (last.date - first.date), 5);
  }
  await chart.press('Home');
  const readout = page.locator('.profile-trend-panel').first().locator('[aria-live]');
  await expect(readout).toContainText('Mar 28, 2025');
  await chart.press('End');
  await expect(readout).toContainText('Sep 28, 2025');
});

test('pitcher search accepts comma-order names and requires a choice for multiple matches', async ({ page }) => {
  await page.route('**/pitchers', async route => {
    const response = await route.fetch();
    const payload = await response.json();
    const gausman = payload.results.find((pitcher: { pitcher: number }) => pitcher.pitcher === 592332);
    payload.results.push({ ...gausman, player_name: 'Gausman, Alex', pitcher: 999999999 });
    await route.fulfill({ response, json: payload });
  });
  await page.goto('/?view=profile');
  const field = page.getByRole('combobox', { name: 'Pitcher' });
  await field.fill('Gausman');
  await expect(page.getByRole('option')).toHaveCount(2);
  await field.press('Enter');
  await expect(field).toHaveValue('Gausman');
  await expect(page.locator('.profile-arsenal-row')).toHaveCount(0);
  await field.fill('Gausman, Kev');
  await field.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Kevin Gausman');
});
