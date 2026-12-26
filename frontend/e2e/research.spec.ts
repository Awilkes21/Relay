import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const compare = '/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01';
const matchup = compare.replace('a_start=2024-04-01&a_end=2024-06-01', 'a_start=2025-04-01&a_end=2025-09-01') + '&b_pitcher_id=592332';

test('a copied comparison restores the section and pitch display without changing the search scope', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare);
  const display = page.locator('.display-pitch-filter-row');
  await display.getByRole('button', { name: 'Clear', exact: true }).click();
  await display.getByRole('button', { name: 'Changeup', exact: true }).click();
  await page.getByRole('group', { name: 'Jump to comparison section' }).getByRole('button', { name: 'Pitch changes' }).click();
  await page.getByRole('button', { name: 'Copy Link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(url.searchParams.get('section')).toBe('comparison_table');
  expect(url.searchParams.get('show_pitches')).toBe('CH');
  expect(url.searchParams.has('pitch_type')).toBe(false);
  const newTab = await context.newPage();
  try {
    const sent = newTab.waitForRequest(r => new URL(r.url()).pathname === '/compare/pitcher');
    await newTab.goto(url.href);
    const api = new URL((await sent).url());
    expect(api.searchParams.has('show_pitches')).toBe(false);
    expect(api.searchParams.has('section')).toBe(false);
    await expect(newTab.locator('#relay-comparison-table')).toBeFocused();
    await expect(newTab.locator('.comparison-table tbody tr')).toHaveCount(1);
    await expect(newTab.locator('.comparison-table tbody th')).toHaveText('Changeup');
  } finally {
    await newTab.close();
  }
  await display.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.reload();
  await expect(page).toHaveURL(/show_pitches=none/);
  await expect(page.getByText('No pitch types selected.')).toBeVisible();
  await expect(page.locator('.comparison-table')).toHaveCount(0);
});

test('paired comparison heatmaps have independent regions and keyboard selection', async ({ page }) => {
  await page.goto(compare + '&section=period_heatmaps');
  const first = page.getByRole('region', { name: 'Period 1 Heatmap' });
  const second = page.getByRole('region', { name: 'Period 2 Heatmap' });
  for (const chart of [first, second]) {
    const plot = chart.getByRole('img', { name: 'Pitch location heatmap' });
    await plot.press('Enter');
    const instructions = await plot.getAttribute('aria-describedby');
    expect(instructions).toBeTruthy();
    expect(await chart.evaluate((element, id) => [...element.querySelectorAll('[id]')].some(node => node.id === id), instructions)).toBe(true);
    await expect(chart.getByRole('region', { name: 'Selected heatmap area' })).toBeVisible();
  }
  const close = second.getByRole('button', { name: 'Clear selection' });
  await close.press('Escape');
  await expect(second.getByRole('img', { name: 'Pitch location heatmap' })).toBeFocused();
  await expect(second.getByRole('region', { name: 'Selected heatmap area' })).toHaveCount(0);
  await expect(first.getByRole('region', { name: 'Selected heatmap area' })).toBeVisible();
  expect(await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(element => element.id);
    return ids.filter((id, index) => ids.indexOf(id) !== index);
  })).toEqual([]);
  await page.getByRole('group', { name: 'Period Heatmaps', exact: true }).getByRole('button', { name: 'Section index' }).click();
  await expect(page.getByRole('group', { name: 'Jump to comparison section' })).toBeFocused();
});

test('paired heatmaps render equal distributions consistently at different sample sizes', async ({ page }) => {
  let baseCount = 0;
  await page.route('**/compare/pitcher?*', async route => {
    const response = await route.fetch();
    const result = await response.json();
    const first = result.chart_data.heatmaps.period_a;
    baseCount = first.total_count;
    const second = { ...first, total_count: first.total_count * 2, max_count: first.max_count * 2,
      cells: first.cells.map((cell: { count: number }) => ({ ...cell, count: cell.count * 2 })) };
    result.chart_data.heatmaps.period_b = second;
    await route.fulfill({ response, json: result });
  });
  await page.goto(compare + '&section=period_heatmaps');
  const scale = page.getByRole('group', { name: 'Shared color scale for both periods' });
  await expect(scale).toContainText(/Smoothed share0%[1-9]/);
  expect(baseCount).toBeGreaterThan(0);
  for (const [name, count] of [['Period 1 Heatmap', baseCount], ['Period 2 Heatmap', baseCount * 2]] as const) {
    await expect(page.getByRole('region', { name })).toContainText(`${count.toLocaleString('en-US')} located pitches`);
  }
  await expect.poll(() => page.locator('.paired-heatmaps canvas').evaluateAll(nodes => {
    if (nodes.length !== 2) return false;
    const [first, second] = nodes as HTMLCanvasElement[];
    const context = first.getContext('2d');
    if (!context) return false;
    const center = context.getImageData(first.width / 2, first.height / 2, 1, 1).data;
    const edge = context.getImageData(first.width / 8, first.height / 2, 1, 1).data;
    return center[3] === 255 && center[0] !== edge[0] && first.toDataURL() === second.toDataURL();
  })).toBe(true);
});

test('paired mode submits one request per period and retries a shared failure in place', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const whiffRequests: string[] = [];
  let fail = true;
  let releaseFailure!: () => void;
  const holdFailure = new Promise<void>(resolve => { releaseFailure = resolve; });
  await page.route('**/pitches/heatmap?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('mode') !== 'whiffs') return route.continue();
    whiffRequests.push(query.get('start_date') ?? '');
    if (fail && query.get('start_date') === '2025-04-01') {
      await holdFailure;
      return route.fulfill({ status: 503, json: { detail: 'Unavailable' } });
    }
    return route.continue();
  });
  await page.goto(compare + '&section=period_heatmaps');
  const modes = page.getByRole('group', { name: 'Mode for both heatmaps' });
  await expect(modes).toHaveCount(1);
  expect(await modes.getByRole('button').evaluateAll(buttons => new Set(buttons.map(button => button.getBoundingClientRect().top)).size)).toBe(1);
  const maps = page.locator('.paired-heatmaps canvas');
  await expect(maps).toHaveCount(2);
  const original = await maps.evaluateAll(items => items.map(item => (item as HTMLCanvasElement).toDataURL()));
  try {
    await modes.getByRole('button', { name: 'Whiffs' }).click();
    await expect(page.locator('.paired-heatmaps').getByText('Loading Whiffs... Still showing All Pitches.')).toBeVisible();
    await expect(page).not.toHaveURL(/mode=whiffs/);
    await expect(modes.getByRole('button', { name: 'All Pitches' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    releaseFailure();
  }
  const retry = page.locator('.paired-heatmaps').getByRole('button', { name: 'Retry Heatmaps' });
  await expect(retry).toBeVisible();
  await expect.poll(() => whiffRequests.length).toBe(2);
  await expect(page.locator('.compare-context')).toBeVisible();
  await expect(maps).toHaveCount(2);
  expect(await maps.evaluateAll(items => items.map(item => (item as HTMLCanvasElement).toDataURL()))).toEqual(original);
  await expect(page.locator('.paired-heatmaps')).toContainText('Could not load Whiffs. Still showing All Pitches.');
  await expect(page).not.toHaveURL(/mode=whiffs/);
  fail = false;
  await retry.click();
  await expect(page.locator('.paired-heatmaps canvas')).toHaveCount(2);
  await expect(modes.getByRole('button', { name: 'Whiffs' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/mode=whiffs/);
  expect(whiffRequests.sort()).toEqual(['2024-04-01', '2024-04-01', '2025-04-01', '2025-04-01']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('draft comparison dates do not replace results or links until a successful run', async ({ page, context }) => {
  await page.goto(matchup);
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
  await page.getByRole('button', { name: 'Custom dates' }).click();
  const form = page.locator('#compare-setup');
  const bEnd = form.locator('input[name=b_end]');
  await expect(bEnd).toHaveValue('2025-06-01');
  await bEnd.fill('2025-05-18');
  await expect(page.getByRole('status').filter({ hasText: 'Unapplied changes' })).toBeVisible();
  await expect(page).toHaveURL(/b_end=2025-06-01/);
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  const share = await page.getByRole('navigation', { name: 'Relay views' }).getByRole('link', { name: 'Compare' }).getAttribute('href');
  const otherTab = await context.newPage();
  await otherTab.goto(share!);
  await expect(otherTab.locator('.compare-context')).toContainText('Kevin Gausman');
  await expect(otherTab).toHaveURL(/b_end=2025-06-01/);
  await otherTab.close();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const fail = async (route: import('@playwright/test').Route) => {
    await pending;
    await route.fulfill({ status: 503 });
  };
  await page.route('**/compare/pitcher?*', fail);
  await form.getByRole('button', { name: 'Compare', exact: true }).click();
  try {
    await expect(page.getByText('Updating comparison. Showing the previous results.', { exact: true })).toBeVisible();
    await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
    await expect(page).toHaveURL(/b_end=2025-06-01/);
  } finally { release(); }
  await expect(page.locator('.error-banner')).toBeVisible();
  await expect(page).toHaveURL(/b_end=2025-06-01/);
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await page.getByRole('button', { name: 'Discard edits' }).click();
  await expect(bEnd).toHaveValue('2025-06-01');
  await page.unroute('**/compare/pitcher?*');
  await bEnd.fill('2025-05-18');
  await form.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page).toHaveURL(/b_end=2025-05-18/);
  await expect(page.locator('.compare-result-header')).toContainText('May 18');
});

test('phone pitch changes fit in Mix and Shape without dropping full metrics', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare);
  const index = page.getByRole('group', { name: 'Jump to comparison section' });
  await index.getByRole('button', { name: 'Pitch changes' }).click();
  const modes = page.getByRole('group', { name: 'Pitch change columns' });
  const table = page.locator('.comparison-table');
  async function exportMetrics() {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV', exact: true }).click()]);
    return readFile((await download.path())!, 'utf8');
  }
  await expect(modes.getByRole('button', { name: 'Mix', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const fits = () => table.locator('..').evaluate(el => el.scrollWidth <= el.clientWidth);
  expect(await fits()).toBe(true);
  const mixCsv = await exportMetrics();
  expect(mixCsv).toContain('period_2_minus_period_1_pitcher_view_hb_delta_inches');
  const usage = table.getByRole('columnheader', { name: 'Usage (pp)', exact: true });
  await usage.getByRole('button').click();
  await expect(usage).toHaveAttribute('aria-sort', 'descending');
  await expect(table.getByRole('rowheader').first()).toHaveText('Sinker');
  await usage.getByRole('button').click();
  await expect(table.getByRole('rowheader').first()).toHaveText('Four-Seam Fastball');
  await modes.getByRole('button', { name: 'Shape', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'IVB (in)' })).toBeVisible();
  expect(await fits()).toBe(true);
  await modes.getByRole('button', { name: 'Mix', exact: true }).click();
  await expect(usage).toHaveAttribute('aria-sort', 'ascending');
  await modes.getByRole('button', { name: 'Shape', exact: true }).click();
  await table.getByRole('button', { name: 'Changeup', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Changeup Pitch Drilldown' })).toBeVisible();
  await modes.getByRole('button', { name: 'All metrics' }).click();
  await expect(table.getByRole('columnheader', { name: 'Mean velo (mph)' })).toBeVisible();
  await expect(table.getByRole('button', { name: 'Changeup', exact: true })).toHaveAttribute('aria-expanded', 'true');
  expect(await exportMetrics()).toBe(mixCsv);
});

test('matchup CSV identifies both applied samples and filters', async ({ page }) => {
  await page.goto(compare + '&b_pitcher_id=694973&batter_hand=L&pitch_type=FF&section=comparison_table');
  const button = page.getByRole('button', { name: 'Export CSV', exact: true });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const [header, row] = (await readFile((await download.path())!, 'utf8')).split('\n');
  const fields = Object.fromEntries(header.split(',').map((name, index) => [JSON.parse(name), JSON.parse(row.split(',')[index])]));
  expect(fields).toMatchObject({
    period_1_pitcher_id: '669373', period_1_pitcher: 'Tarik Skubal',
    period_1_start: '2024-04-01', period_1_end: '2024-06-01',
    period_2_pitcher_id: '694973', period_2_pitcher: 'Paul Skenes',
    period_2_start: '2025-04-01', period_2_end: '2025-06-01',
    pitch_type_filter: 'FF', batter_side_filter: 'L',
  });
});

test('comparison drilldown requests only the visible raw sample and retries locally', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const rawRequests: URL[] = [];
  await page.route('**/pitches?*', route => {
    rawRequests.push(new URL(route.request().url()));
    return rawRequests.length <= 2 ? route.fulfill({ status: 503 }) : route.continue();
  });
  await page.goto(compare);
  await page.getByRole('group', { name: 'Jump to comparison section' }).getByRole('button', { name: 'Pitch changes' }).click();
  await page.locator('.comparison-table').getByRole('button', { name: 'Changeup', exact: true }).click();
  const drilldown = page.getByRole('region', { name: 'Changeup Pitch Drilldown' });
  await expect(drilldown).toBeFocused();
  await expect(drilldown).toContainText('Period 1 n=242');
  expect(rawRequests).toEqual([]);
  await drilldown.getByRole('button', { name: 'Expand pitch samples' }).click();
  await expect(drilldown.getByRole('button', { name: 'Retry samples' })).toBeVisible();
  await drilldown.getByRole('button', { name: 'Retry samples' }).click();
  const sample = drilldown.getByRole('region', { name: 'Period 1 raw pitches' });
  await expect(sample.getByRole('table').locator('tbody tr')).toHaveCount(25);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect(rawRequests).toHaveLength(4);
  for (const url of rawRequests) {
    expect(url.searchParams.get('limit')).toBe('25');
    expect(url.searchParams.get('pitch_type')).toBe('CH');
  }
  await drilldown.getByRole('button', { name: 'Collapse pitch samples' }).click();
  await drilldown.getByRole('button', { name: 'Expand pitch samples' }).click();
  await expect(sample.getByRole('table')).toBeVisible();
  expect(rawRequests).toHaveLength(4);
});

test('a phone can jump straight to collapsed comparison tables with keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare);
  const summary = page.locator('.compare-context tbody');
  await expect(summary.locator('td').filter({ hasText: /pts/ }).first()).toHaveCSS('white-space', 'nowrap');
  const index = page.getByRole('group', { name: 'Jump to comparison section' });
  await index.getByRole('button', { name: 'Period tables' }).click();
  const periodHeader = page.getByRole('group', { name: 'Period tables', exact: true });
  await expect(periodHeader).toBeFocused();
  await expect(periodHeader.getByRole('button', { name: 'Collapse period tables' })).toHaveAttribute('aria-expanded', 'true');
  const periods = page.getByRole('group', { name: 'Period table columns' });
  await periods.getByRole('button', { name: 'Shape', exact: true }).click();
  const periodTable = page.getByRole('region', { name: 'Period 1 pitch metrics' });
  await expect(periodTable.getByRole('columnheader', { name: 'HB (in)' })).toBeVisible();
  expect(await periodTable.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await index.getByRole('button', { name: 'Heatmaps' }).click();
  const maps = page.getByRole('group', { name: 'Period Heatmaps', exact: true });
  await expect(maps).toBeFocused();
  await expect(maps.getByRole('button', { name: 'Collapse period heatmaps' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('img', { name: 'Pitch location heatmap', exact: true }).first()).toBeVisible();
});

test('movement comparison has one plot stop and keeps the detail inset off the main plot', async ({ page }) => {
  await page.goto(compare);
  const chart = page.getByRole('img', { name: 'Pitch movement comparison chart' });
  const readout = page.locator('.movement-keyboard-readout');
  await chart.focus();
  await expect(readout).not.toBeEmpty();
  const first = await readout.textContent();
  await chart.press('ArrowRight');
  await expect(readout).not.toHaveText(first!);
  await expect(chart.locator('[tabindex]')).toHaveCount(0);
  await chart.press('Enter');
  await expect(readout).toContainText('Selected.');
  await expect(chart.locator('.compare-movement-inset')).toHaveCount(0);
  await expect(page.locator('.movement-selected-inset')).toBeVisible();
  await chart.press('Escape');
  await expect(page.locator('.movement-selected-inset')).toHaveCount(0);
});

test('movement distinguishes thrown pitches, per-axis samples, and no pitches', async ({ page, request }) => {
  const response = await request.get('/compare/pitcher?pitcher_id=669373&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01');
  expect(response.ok()).toBeTruthy();
  const actual = await response.json();
  expect(actual.period_a.metrics.movement_samples.CH.horizontal).toBe(actual.period_a.metrics.pitch_usage.CH.count);
  await page.route('**/compare/pitcher?*', async route => {
    const original = await route.fetch();
    const result = await original.json();
    const a = result.period_a.metrics;
    const b = result.period_b.metrics;
    a.movement_samples.CH = { horizontal: 7, vertical: 12 };
    a.average_horizontal_break.CH = 18;
    a.average_induced_vertical_break.CH = 21;
    delete b.average_horizontal_break.CH;
    b.movement_samples.CH.horizontal = 0;
    delete a.pitch_usage.SL;
    delete a.average_horizontal_break.SL;
    delete a.average_induced_vertical_break.SL;
    a.movement_samples.FF.horizontal = 7;
    a.average_horizontal_break.FF = 40;
    await route.fulfill({ response: original, json: result });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare + '&section=movement');
  const movement = page.getByRole('region', { name: 'Movement Comparison', exact: true });
  const legend = movement.getByRole('group', { name: 'Inspect pitch type' });
  await legend.getByRole('button', { name: 'Changeup', exact: true }).press('Enter');
  const readout = movement.locator('.movement-readout');
  await expect(readout).toContainText('HB -18.0 in (7 measured)');
  await expect(readout).toContainText('IVB 21.0 in (12 measured)');
  await expect(readout).toContainText('HB unavailable');
  await expect(readout).not.toContainText('0 pitches');
  await expect(readout).toContainText('Low sample');
  const detail = movement.getByRole('region', { name: 'Changeup', exact: true });
  await expect(detail.getByRole('row', { name: /^P1/ })).toContainText('n=7');
  await expect(detail.getByRole('row', { name: /^P2/ })).toContainText(String(actual.period_b.metrics.pitch_usage.CH.count));
  await expect(movement.locator('.movement-mover-callout')).not.toContainText('Four-Seam Fastball');
  await legend.getByRole('button', { name: 'Slider', exact: true }).press('Enter');
  await expect(readout).toContainText('No pitches thrown');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('location delta bins support keyboard inspection without covering the plot', async ({ page }) => {
  await page.goto(compare);
  const plot = page.getByRole('img', { name: 'Comparison pitch location delta heatmap' });
  const panel = page.locator('.delta-heatmap-panel');
  await plot.focus();
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText('Location 1 of');
  await plot.press('ArrowRight');
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText('Location 2 of');
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText(/(Above zone|Below zone|Upper zone|Lower zone), (arm side|glove side|middle)/i);
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText(/Period 1: .* out of .* located.*Period 2: .* out of .* located/);
  await expect(panel.locator('.scatter-readout')).toContainText(/Period 1.*Period 2.*Change/);
  await expect(panel.locator('.scatter-readout')).toContainText('Bin center');
  await expect(plot.locator('.scatter-inspection-ring')).toHaveCount(1);
  await plot.press('Enter');
  await expect(panel.locator('.scatter-readout')).toContainText('Pinned bin');
  await plot.press('Escape');
  await expect(panel.locator('.scatter-readout')).not.toContainText('Pinned bin');
});

test('location delta color and pinned counts agree with the matched bins', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher');
  await page.goto(compare + '&section=location_delta');
  const data = (await (await response).json()).chart_data.heatmaps;
  type Cell = { x_bin: number; z_bin: number; count: number };
  const a: Cell[] = data.period_a.cells;
  const b: Cell[] = data.period_b.cells;
  const totalA: number = data.period_a.total_count;
  const totalB: number = data.period_b.total_count;
  const matching = (cells: Cell[], cell: Cell) => cells.find(x => x.x_bin === cell.x_bin && x.z_bin === cell.z_bin)?.count ?? 0;
  const largest = [...a, ...b].map(cell => {
    const countA = matching(a, cell);
    const countB = matching(b, cell);
    return { countA, countB, delta: countB / totalB - countA / totalA };
  }).sort((first, second) => second.delta - first.delta)[0];
  const panel = page.getByRole('region', { name: 'Location Share Delta', exact: true });
  const increase = panel.getByRole('button', { name: /Largest increase/ });
  const decrease = panel.getByRole('button', { name: /Largest decrease/ });
  const readout = panel.locator('.scatter-readout');
  await increase.press('Enter');
  await expect(increase).toHaveAttribute('aria-pressed', 'true');
  await expect(readout).toContainText(`${largest.countA} / ${totalA.toLocaleString('en-US')} (${(largest.countA / totalA * 100).toFixed(2)}%)`);
  await expect(readout).toContainText(`${largest.countB} / ${totalB.toLocaleString('en-US')} (${(largest.countB / totalB * 100).toFixed(2)}%)`);
  await expect(readout).toContainText(`+${(largest.delta * 100).toFixed(2)} pp`);
  await expect(panel.locator('.scatter-keyboard-readout')).toContainText(`Increase of ${(largest.delta * 100).toFixed(2)} percentage points`);
  const colorAtSelected = () => panel.evaluate(el => {
    const canvas = el.querySelector('canvas')!;
    const marker = el.querySelector<SVGRectElement>('.scatter-inspection-ring')!.getBBox();
    const x = (marker.x + marker.width / 2) * canvas.width / 640;
    const y = (marker.y + marker.height / 2) * canvas.height / 460;
    const [r, , b] = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
    return r - b;
  });
  expect(await colorAtSelected()).toBeGreaterThan(0);
  await decrease.click();
  expect(await colorAtSelected()).toBeLessThan(0);
  await decrease.press('Escape');
  await expect(readout).not.toContainText('Pinned bin');
  await panel.getByRole('button', { name: 'Section index' }).click();
  await expect(page.getByRole('group', { name: 'Jump to comparison section' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('identical location shares show no change and remain inspectable by touch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.route('**/compare/pitcher?*', async route => {
      const response = await route.fetch();
      const result = await response.json();
      const map = result.chart_data.heatmaps.period_a;
      result.chart_data.heatmaps.period_b = map;
      await route.fulfill({ response, json: result });
    });
    await page.goto(compare + '&section=location_delta');
    const panel = page.locator('.delta-heatmap-panel');
    const plot = panel.getByRole('img');
    await expect(panel.getByText('No change in location share.')).toBeVisible();
    await expect(panel.getByRole('button', { name: /Largest/ })).toHaveCount(0);
    await plot.focus();
    const marker = await plot.locator('.scatter-inspection-ring').boundingBox();
    const bounds = await plot.boundingBox();
    await plot.tap({ position: { x: marker!.x + marker!.width / 2 - bounds!.x, y: marker!.y + marker!.height / 2 - bounds!.y } });
    await expect(panel.locator('.scatter-readout')).toContainText('Pinned bin');
    await expect(panel.locator('.scatter-readout')).toContainText('0.00 pp');
  } finally { await context.close(); }
});

test('location delta does not compare a located sample with an unmeasurable period', async ({ page }) => {
  await page.route('**/compare/pitcher?*', async route => {
    const response = await route.fetch();
    const comparison = await response.json();
    comparison.chart_data.heatmaps.period_b = { ...comparison.chart_data.heatmaps.period_b, total_count: 0, cells: [] };
    await route.fulfill({ response, json: comparison });
  });
  await page.goto(compare);
  const panel = page.locator('.delta-heatmap-panel');
  await expect(panel.getByRole('status')).toContainText('Period 2 has none');
  await expect(panel.locator('canvas')).toHaveCount(0);
});

async function editComparison(page: Page) {
  await page.goto(compare);
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
}

test('presets stay within the chosen season and use adjacent UTC date ranges', async ({ page }) => {
  await editComparison(page);
  await page.getByLabel('Preset season').selectOption('2025');
  const dates = async () => Promise.all(['a_start', 'a_end', 'b_start', 'b_end'].map(async key => {
    const date = await page.locator('input[name=' + key + ']').inputValue();
    expect(date).toMatch(/^2025-/);
    return Date.parse(date) / 86400000;
  }));
  await page.getByRole('button', { name: 'First vs second half of date range' }).click();
  await expect(page.locator('.compare-period-preview')).toContainText('2025');
  const [start, mid, next, end] = await dates();
  expect(next - mid).toBe(1);
  expect(Math.abs((mid - start) - (end - next))).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Previous 30 vs Last 30' }).click();
  expect(await dates()).toEqual([end - 59, end - 30, end - 29, end]);
});

test('shared-season matchup agrees with profiles, loads both maps and survives reload', async ({ page, request }) => {
  await editComparison(page);
  await page.getByLabel('Compare against').selectOption('592332');
  await page.getByLabel('Shared season').selectOption('2025');
  await page.getByRole('button', { name: 'Use full season' }).click();
  const response = page.waitForResponse(r => r.url().includes('/compare/pitcher?') && r.url().includes('b_pitcher_id=592332'));
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  const result = await (await response).json();
  expect(result.period_b.pitcher_id).toBe(592332);
  for (const [period, id] of [['period_a', 669373], ['period_b', 592332]] as const) {
    const profile = await (await request.get('/pitches/profile/summary?pitcher_id=' + id + '&season=2025')).json();
    const { metrics, start, end } = result[period];
    expect(metrics.pitch_count).toBe(profile.pitch_count);
    for (const key of ['strike_rate', 'whiff_rate', 'zone_rate']) {
      expect(metrics[key]).toBeCloseTo(profile.metrics[key], 8);
    }
    const map = await (await request.get('/pitches/heatmap?pitcher_id=' + id + '&start_date=' + start + '&end_date=' + end)).json();
    expect(result.chart_data.heatmaps[period].total_count).toBe(map.total_count);
  }
  await expect(page).toHaveURL(/b_pitcher_id=592332/);
  await page.reload();
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await expect(page.locator('.compare-context')).toContainText('Tarik Skubal');
  await expect(page.locator('.compare-context')).not.toContainText(/rose|fell|Splitter usage/);
});

test('Ask resolves both names and opens the matchup directly', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Skubal vs Gausman 2025');
  await input.press('Enter');
  await expect(page.locator('.compare-context')).toContainText('Kevin Gausman');
  await expect(page).toHaveURL(/b_pitcher_id=592332/);
});

test('Ask preserves two-pitcher location delta intent without reusing the previous map mode', async ({ page }) => {
  await page.goto(compare + '&mode=whiffs');
  await expect(page.locator('.compare-context')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  await input.fill('Compare Skubal and Gausman 2025 location share delta');
  const compareRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/compare/pitcher');
  await input.press('Enter');
  expect(new URL((await compareRequest).url()).searchParams.get('heatmap_mode')).toBe('all');
  const answer = page.locator('.home-answer-card');
  await expect(answer.getByRole('region', { name: 'Location Share Delta' })).toContainText('Kevin Gausman minus Tarik Skubal');
  await answer.getByRole('button', { name: 'Open Full Compare' }).click();
  await expect(page).toHaveURL(/section=location_delta/);
  await expect(page).not.toHaveURL(/mode=whiffs/);
});

test('splitter velocity uses the 2025 league reference, not the demo pool', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS');
  await expect(page.locator('.profile-arsenal-row.is-active .velocity-rank')).toHaveText(/^\d+ \(n=146\)$/);
  await page.getByRole('button', { name: 'Sort by MLB velo percentile' }).click();
  await expect(page.locator('.velocity-rank').last()).toHaveText('-');
});

test('a missing season is explained and never silently replaced', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_name=Gerrit+Cole&season=2025');
  await expect(page.locator('.error-banner')).toContainText('No cached games for Gerrit Cole in 2025');
  await expect(page.locator('.profile-season-button', { hasText: '2025' })).toHaveCount(0);
  await page.locator('.profile-season-button', { hasText: '2024' }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toBeVisible();
  await expect(page).toHaveURL(/season=2024/);
});

test('outdated links never substitute a different pitcher by name', async ({ page }) => {
  for (const view of ['profile', 'explorer', 'compare']) {
    await page.goto('/?view=' + view + '&pitcher_id=1&pitcher_name=Kevin+Gausman');
    await expect(page.locator('.error-banner')).toContainText('The pitcher in this link is not in the current cache');
    await expect(page).toHaveURL(/pitcher_id=1(?:&|$)/);
  }
  await page.goto(matchup.replace('b_pitcher_id=592332', 'b_pitcher_id=1'));
  await expect(page.locator('.error-banner')).toContainText('The second pitcher in this link is not in the current cache');
});

test('opening an indexed player below the fold resets scroll and transfers focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 680 });
  await page.goto('/');
  const lastRow = page.locator('.index-table tbody tr').last();
  const name = await lastRow.locator('th button').innerText();
  const explore = lastRow.getByRole('button', { name: `Explore ${name}`, exact: true });
  await explore.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await explore.click();
  await expect(page.getByRole('heading', { name: 'Pitch Explorer', exact: true })).toBeVisible();
  await expect(page.locator('#workspace-content')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('.explorer-search-bar')).toContainText(name);
});

test('saved matchups open from a blank workspace with their mode and can be removed', async ({ page }) => {
  await page.goto(matchup + '&mode=whiffs');
  const display = page.locator('.display-pitch-filter-row');
  await display.getByRole('button', { name: 'Clear', exact: true }).click();
  await display.getByRole('button', { name: 'Changeup', exact: true }).click();
  await page.getByRole('group', { name: 'Jump to comparison section' }).getByRole('button', { name: 'Period tables' }).click();
  await page.locator('.matchup-save summary').click();
  const name = page.getByRole('textbox', { name: 'Comparison name' });
  await name.fill('Lefty vs righty');
  await name.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Comparison saved.' })).toBeVisible();

  await page.goto('/?view=compare');
  await expect(page.locator('.compare-result-header')).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  const requested = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher' && r.ok());
  await page.getByRole('button', { name: 'Lefty vs righty', exact: true }).click();
  const response = await (await requested).json();
  expect(response.chart_data.heatmap_mode).toBe('whiffs');
  expect(response.period_b.pitcher_id).toBe(592332);
  await expect(page).toHaveURL(/mode=whiffs/);
  await expect(page).toHaveURL(/section=period_tables&show_pitches=CH/);
  await expect(page.locator('#relay-period-tables')).toBeFocused();
  await expect(page.getByRole('region', { name: 'Kevin Gausman pitch metrics' }).getByRole('rowheader')).toHaveText('Changeup');
  await page.getByRole('link', { name: 'Open Kevin Gausman profile' }).click();
  await expect(page.locator('.profile-hero h3')).toHaveText('Kevin Gausman | 2025');
  await page.goBack();
  await expect(page).toHaveURL(/mode=whiffs/);
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await page.getByRole('button', { name: 'Expand saved comparisons' }).click();
  await page.getByRole('button', { name: 'Remove Lefty vs righty' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comparison removed.' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.compare-result-header')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand saved comparisons' })).toHaveCount(0);
});

test('each matchup profile link carries its pitcher, season and scoped pitch into a new tab', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(compare + '&b_pitcher_id=592332&pitch_type=FF&section=location_delta');
  const header = page.locator('.compare-result-header');
  const first = header.getByRole('link', { name: 'Open Tarik Skubal profile' });
  const second = header.getByRole('link', { name: 'Open Kevin Gausman profile' });
  await expect(first).toHaveAttribute('href', /pitcher_id=669373.*season=2024.*pitch_type=FF/);
  await expect(second).toHaveAttribute('href', /pitcher_id=592332.*season=2025.*pitch_type=FF/);
  const [other] = await Promise.all([context.waitForEvent('page'), first.click({ modifiers: ['ControlOrMeta'] })]);
  try {
    await expect(other.locator('.profile-hero h3')).toHaveText('Tarik Skubal | 2024');
    await expect(other.locator('.profile-arsenal-row.is-active')).toContainText('Four-Seam Fastball');
    await expect(page).toHaveURL(/section=location_delta/);
  } finally { await other.close(); }
  await second.click();
  await expect(page.locator('.profile-hero h3')).toHaveText('Kevin Gausman | 2025');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Four-Seam Fastball');
  await page.goBack();
  await expect(page.locator('#relay-delta-heatmap')).toBeFocused();
  await expect(page).toHaveURL(/b_pitcher_id=592332.*section=location_delta/);
});

test('swapping a matchup reverses the deltas and keeps dates attached to each pitcher', async ({ page }) => {
  const loaded = () => page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher' && r.ok());
  const initial = loaded();
  await page.goto(matchup);
  const original = await (await initial).json();
  const swappedResponse = loaded();
  await page.getByRole('button', { name: 'Swap comparison sides' }).click();
  const swapped = await (await swappedResponse).json();
  expect(swapped.pitcher_id).toBe(original.period_b.pitcher_id);
  expect(swapped.period_b.pitcher_id).toBe(original.pitcher_id);
  expect(swapped.period_a.end).toBe(original.period_b.end);
  expect(swapped.period_b.end).toBe(original.period_a.end);
  expect(swapped.deltas.strike_rate).toBeCloseTo(-original.deltas.strike_rate, 8);
  await expect(page.locator('.matchup-side--a')).toContainText('Kevin Gausman');
  await expect(page.locator('.matchup-side--b')).toContainText('Tarik Skubal');
});

test('one empty sample explains what is missing and recovers without resetting dates', async ({ page }) => {
  await page.goto(compare + '&b_pitcher_id=592332&pitch_type=CH');
  const note = page.locator('.compare-empty-note');
  await expect(note).toContainText('No matching pitches in Kevin Gausman');
  await expect(page.locator('#relay-delta-heatmap')).toHaveCount(0);
  await note.getByRole('button', { name: 'Adjust dates' }).click();
  await expect(page.locator('input[name=b_start]')).toBeFocused();
  await note.getByRole('button', { name: 'Compare all pitches' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('#relay-delta-heatmap')).toBeVisible();
  await expect(page).toHaveURL(/b_start=2025-04-01/);
  await expect(page).not.toHaveURL(/pitch_type=/);
});

test('clear pitch display hides pitch-type views, and All restores them', async ({ page }) => {
  await page.goto(compare);
  const controls = page.locator('.display-pitch-filter-actions');
  await controls.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('.display-pitch-filter-heading')).toContainText('0 /');
  await expect(page.locator('.pitch-display-chip[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator('.comparison-table')).toHaveCount(0);
  await expect(page.getByText('No pitch types selected.')).toBeVisible();
  await expect(page.locator('.compare-context')).toBeVisible();
  await controls.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.comparison-table')).toBeVisible();
});

test('phone comparison setup keeps presets compact and preserves dates when switching modes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await editComparison(page);
  const periods = page.locator('.compare-step--periods');
  await expect(periods.getByRole('button', { name: 'Presets' })).toHaveAttribute('aria-pressed', 'true');
  const first = periods.locator('input[name=a_start]');
  await expect(first).toBeHidden();
  await periods.getByRole('button', { name: 'Custom dates' }).click();
  await expect(first).toBeVisible();
  await expect(first).toHaveValue('2024-04-01');
  await first.fill('2024-04-03');
  await periods.getByRole('button', { name: 'Presets' }).click();
  await expect(periods.locator('.compare-period-preview')).toContainText('Apr 3');
  await expect(first).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.locator('.compare-result-header')).toContainText('Apr 3');
});
