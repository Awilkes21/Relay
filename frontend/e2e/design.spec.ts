import { test, expect } from '@playwright/test';

test('phone navigation keeps five full tap targets and a single active underline', async ({ page }) => {
  await page.goto('/?view=teams&season=2025');
  const nav = page.getByRole('navigation', { name: 'Relay views' });
  const active = nav.locator('[aria-current="page"]');
  await expect(active).toHaveAccessibleName('Teams');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [405, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await nav.evaluate(el => {
      const links = [...el.querySelectorAll('a')];
      const boxes = links.map(link => link.getBoundingClientRect());
      return {
        overflow: el.scrollWidth - el.clientWidth,
        fits: boxes.every((box, i) => box.width >= 44 && box.height >= 44 && box.top === boxes[0].top &&
          box.left >= (boxes[i - 1]?.right ?? 0) && box.right <= innerWidth && links[i].scrollWidth <= links[i].clientWidth),
        marked: links.filter(link => getComputedStyle(link).borderBottomColor !== 'rgba(0, 0, 0, 0)').map(link => link.textContent),
      };
    });
    expect(layout, `${width}px`).toEqual({ overflow: 0, fits: true, marked: ['Teams'] });
    await expect(nav.getByRole('link')).toHaveCount(5);
    await expect(active).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await nav.getByRole('link', { name: 'Pitch Explorer' }).click();
  await expect(active).toHaveAccessibleName('Pitch Explorer');
  await expect(active).not.toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)');
});

test('forced colors distinguish selected navigation, modes, tabs, and keyboard focus', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations&mode=whiffs');
  const nav = page.getByRole('navigation', { name: 'Relay views' });
  const explorer = nav.getByRole('link', { name: 'Pitch Explorer' });
  const overview = page.getByRole('tab', { name: 'Overview' });
  const locations = page.getByRole('tab', { name: 'Locations' });
  const whiffs = page.getByRole('button', { name: 'Whiffs', exact: true });
  const all = page.getByRole('button', { name: 'All Pitches', exact: true });
  for (const choice of [explorer, locations, whiffs]) {
    await expect(choice).toHaveCSS('text-decoration-thickness', '2px');
    await expect(choice).toHaveCSS('text-decoration-line', 'underline');
  }
  for (const choice of [nav.getByRole('link', { name: 'Home' }), overview, all]) {
    await expect(choice).not.toHaveCSS('text-decoration-thickness', '2px');
  }
  await expect(page.getByRole('group', { name: 'Heatmap color scale' }).locator('.heatmap-gradient')).toHaveCSS('background-image', /linear-gradient/);
  await all.press('Enter');
  await expect(all).toHaveCSS('text-decoration-thickness', '2px');
  await expect(whiffs).not.toHaveCSS('text-decoration-thickness', '2px');
  await expect(all).toHaveCSS('outline-style', 'solid');
});

test('forced colors distinguish the current Compare section and Explorer location panel', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01');
  const sections = page.getByRole('group', { name: 'Jump to comparison section' });
  const summary = sections.getByRole('button', { name: 'Summary', exact: true });
  const changes = sections.getByRole('button', { name: 'Pitch changes' });
  await expect(summary).toHaveCSS('text-decoration-thickness', '2px');
  await changes.press('Enter');
  await expect(changes).toHaveAttribute('aria-current', 'location');
  await expect(changes).toHaveCSS('text-decoration-thickness', '2px');
  await expect(summary).not.toHaveCSS('text-decoration-thickness', '2px');

  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations&panel=strike_zone');
  const panels = page.getByRole('navigation', { name: 'Location charts' });
  const strikeZone = panels.getByRole('button', { name: 'Strike zone' });
  const heatmap = panels.getByRole('button', { name: 'Pitch heatmap' });
  await expect(strikeZone).toHaveCSS('text-decoration-thickness', '2px');
  await heatmap.press('Enter');
  await expect(heatmap).toHaveAttribute('aria-current', 'location');
  await expect(heatmap).toHaveCSS('text-decoration-thickness', '2px');
  await expect(strikeZone).not.toHaveCSS('text-decoration-thickness', '2px');
});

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
  await expect(page.getByRole('img', { name: 'Pitch movement scatter plot' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Locations', exact: true }).click();
  await expect(page.getByText('No pitch locations match these chart filters.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Strike zone pitch location scatter plot' })).not.toHaveAttribute('tabindex');
});

test('Explorer movement keeps extreme measurements visible or explicitly outside the chosen scale', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/pitches?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    const pitch = body.results[0];
    body.results = [
      { ...pitch, pfx_x: 0.75, pfx_z: 1.5, arm_angle: 45 },
      { ...pitch, pfx_x: null, pfx_z: 1.5, arm_angle: 75 },
      { ...pitch, pfx_x: -2.5, pfx_z: 2.5, arm_angle: 25 },
    ];
    body.count = 3;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&tab=movement');
  const chart = page.getByRole('region', { name: 'Movement', exact: true });
  const plot = chart.getByRole('img', { name: 'Pitch movement scatter plot' });
  const scales = chart.getByRole('group', { name: 'Movement scale' });
  await expect(chart).toContainText('1 pitch without both movement measurements');
  await expect(chart).toContainText('Outer ring: 60 in');
  await expect(chart).toContainText('Mean arm angle: 35 deg (2 measured pitches)');
  await expect(plot.locator('.pitch-point')).toHaveCount(2);
  expect(await plot.evaluate(svg => {
    const outer = svg.querySelector<SVGCircleElement>('.movement-plot-background')!;
    return [...svg.querySelectorAll<SVGCircleElement>('.pitch-point')].every(point =>
      Math.hypot(point.cx.baseVal.value - outer.cx.baseVal.value, point.cy.baseVal.value - outer.cy.baseVal.value) < outer.r.baseVal.value);
  })).toBeTruthy();
  await scales.getByRole('button', { name: '30 in radius' }).click();
  await expect(chart).toContainText('1 pitch outside the 30 in radius');
  await expect(chart).toContainText('Mean arm angle: 45 deg (1 measured pitch)');
  await expect(plot.locator('.pitch-point')).toHaveCount(1);
  await plot.press('Enter');
  await expect(chart.locator('.scatter-readout')).toContainText('Selected pitch');
  const narrow = (await plot.boundingBox())!.width;
  await chart.getByRole('button', { name: 'Expand movement chart', exact: true }).click();
  expect((await plot.boundingBox())!.width).toBeGreaterThan(narrow);
  await expect(chart.locator('.scatter-readout')).toContainText('Selected pitch');
  await expect(page).toHaveURL(/tab=movement/);
  await scales.getByRole('button', { name: 'Full range' }).click();
  await expect(plot.locator('.pitch-point')).toHaveCount(2);
});

test('expanded strike zone stays in keyboard order and Escape restores the control', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations&panel=strike_zone');
  const chart = page.getByRole('region', { name: 'Strike Zone', exact: true });
  const plot = chart.getByRole('img', { name: 'Strike zone pitch location scatter plot' });
  const expand = chart.getByRole('button', { name: 'Expand strike zone chart', exact: true });
  const original = (await plot.boundingBox())!.width;
  await expand.press('Enter');
  const collapse = chart.getByRole('button', { name: 'Collapse expanded strike zone chart', exact: true });
  await expect(collapse).toBeFocused();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  expect((await plot.boundingBox())!.width).toBeGreaterThan(original);
  await page.keyboard.press('Tab');
  await expect(chart.locator(':focus')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(expand).toBeFocused();
  await expect(page).toHaveURL(/panel=strike_zone/);
});

test('the phone location lens keeps active selections visible and reset restores zoom', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&tab=locations');
  const lens = page.getByRole('group', { name: 'Strike zone lens' });
  const pitch = lens.getByLabel('Pitch type');
  const count = lens.getByLabel('Count');
  const zoom = page.getByRole('group', { name: 'Strike zone chart actions' }).getByLabel('Zoom');
  await pitch.selectOption('FS');
  await count.selectOption('two_strikes');
  await lens.getByLabel('Color by').selectOption('result');
  await zoom.selectOption('2');
  await expect(pitch).toHaveValue('FS');
  await expect(count).toHaveValue('two_strikes');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole('button', { name: 'Reset strike zone lens' }).click();
  await expect(zoom).toHaveValue('1');
  await expect(pitch).toHaveValue('');
  await expect(count).toHaveValue('all');
});

test('strike zone separates missing locations, chart filters and zoom from map bounds', async ({ page }) => {
  await page.route('**/pitches?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    const pitch = body.results[0];
    body.results = [0, 2, 3, null].map((plate_x, index) => ({
      ...pitch, plate_x, plate_z: 2.5, pitch_type: index === 1 ? 'SL' : 'FF',
    }));
    body.count = body.results.length;
    await route.fulfill({ response, json: body });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations');
  const zone = page.getByRole('region', { name: 'Strike Zone', exact: true });
  await expect(zone).toHaveAccessibleDescription('In view: 2 of 3 located pitches');
  await zone.getByLabel('Zoom').selectOption('2');
  await expect(zone).toHaveAccessibleDescription('In view: 1 of 3 located pitches');
  await zone.getByLabel('Pitch type').selectOption('FF');
  await expect(zone).toHaveAccessibleDescription('In view: 1 of 2 located pitches after filters');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('paired heatmaps and the delta use in-bounds counts for each period', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/compare/pitcher');
  await page.goto('/?view=compare&pitcher_name=Tarik+Skubal&a_start=2024-04-01&a_end=2024-06-01&b_start=2025-04-01&b_end=2025-06-01&section=period_heatmaps');
  const { period_a, period_b } = (await (await response).json()).chart_data.heatmaps;
  const delta = page.locator('.delta-heatmap-panel');
  await delta.getByRole('img').focus();
  for (const [index, map] of [period_a, period_b].entries()) {
    const total = map.cells.reduce((sum: number, cell: { count: number }) => sum + cell.count, 0).toLocaleString('en-US');
    const period = `Period ${index + 1}`;
    await expect(page.getByRole('region', { name: `${period} Heatmap` })).toHaveAccessibleDescription(`In bounds: ${total} located pitches`);
    await expect(delta.locator('.delta-samples dd').nth(index)).toContainText(`${total} pitches in bounds`);
    await expect(delta.locator('.scatter-keyboard-readout')).toContainText(`out of ${total} located pitches in bounds`);
  }
});

test('heatmap regional measurements use every pitch type and only measured exit velocities', async ({ page }) => {
  await page.route('**/pitches/heatmap?*', async route => {
    const cell = { z_bin: 12, z_start: 2.4, z_end: 2.6, density: 1, average_velocity: 90, top_pitch_count: 8, top_pitch_share: .8 };
    await route.fulfill({ json: {
      mode: 'all', x_bins: 25, z_bins: 25, domain: { x_min: -2.5, x_max: 2.5, z_min: 0, z_max: 5 },
      total_count: 15, max_count: 10, cells: [
        { ...cell, x_bin: 12, x_start: -.1, x_end: .1, count: 10, share: 10 / 15, velocity_count: 10,
          average_exit_velocity: 93, exit_velocity_count: 2, max_exit_velocity: 96, top_pitch_type: 'SL', pitch_type_counts: { SL: 8, FF: 2 } },
        { ...cell, x_bin: 13, x_start: .1, x_end: .3, count: 5, share: 5 / 15, velocity_count: 5,
          average_exit_velocity: 105, exit_velocity_count: 1, max_exit_velocity: 105, top_pitch_type: 'FF', pitch_type_counts: { FF: 3, SL: 2 } },
      ],
    } });
  });
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&tab=locations');
  const heatmap = page.getByRole('img', { name: 'Pitch location heatmap' });
  const map = page.getByRole('region', { name: 'Pitch Heatmap', exact: true });
  await expect(map).toHaveAccessibleDescription('In bounds: 15 located pitches');
  await expect(map.getByText('Map bounds: -2.5 to 2.5 ft across, 0 to 5 ft high.')).toBeVisible();
  await heatmap.focus();
  await heatmap.press('Enter');
  const region = page.locator('.heatmap-selection-panel');
  await expect(region).toContainText('15 pitches');
  await expect(region).toContainText('Share of mapped pitches');
  await expect(region).toContainText('Slider (66.7%)');
  await expect(region).not.toContainText('Avg velocity');
  await expect(region).toContainText('97.0 mph');
  await expect(region).toContainText('3 measurements');
  await expect(page.getByRole('status').filter({ hasText: '15 pitches in the selected region' })).toBeAttached();
  await heatmap.press('Escape');
  await expect(region).toHaveCount(0);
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

test('a Home heatmap example opens the corresponding chart and full Explorer tab', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/');
  await page.getByText('Example questions', { exact: true }).click();
  await page.getByRole('button', { name: /Show Kevin Gausman's 2026 splitter heatmap/ }).click();
  await expect(page.locator('.home-answer-card canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Open Full Explorer' }).click();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/pitch_type=FS.*tab=locations/);
  await expect(page.locator('#relay-pitch-heatmap canvas')).toBeVisible();
});

test('tablet profile keeps the season metrics in one row above the arsenal', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS');
  const metrics = page.locator('.profile-metric-grid .metric-card');
  await expect(metrics).toHaveCount(3);
  await expect(metrics).toContainText(['Strike events', 'Whiffs / pitch', 'Zone rate']);
  const selected = page.locator('.profile-arsenal-row.is-active');
  await expect(selected).toContainText('Splitter');
  await expect(selected.locator('td').nth(3)).toHaveText('84.9');
  await expect(selected.locator('td').nth(4)).toHaveText('1692');
  const bounds = await metrics.evaluateAll(cards => cards.map(card => {
    const { top, left } = card.getBoundingClientRect();
    return { top, left };
  }));
  expect(new Set(bounds.map(({ top }) => top)).size).toBe(1);
  expect(new Set(bounds.map(({ left }) => left)).size).toBe(3);
  await expect(page.getByRole('heading', { name: 'Arsenal', exact: true })).toBeInViewport();
  const arsenalTable = page.locator('.profile-arsenal .table-wrap');
  await expect(arsenalTable.getByRole('columnheader')).toHaveCount(10);
  expect(await arsenalTable.evaluate(wrap => wrap.scrollWidth - wrap.clientWidth)).toBe(0);
});

test('phone profile jumps to pitch analysis and holds the arm-angle scale when switching pitches or intervals', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS');
  const nav = page.getByRole('navigation', { name: 'Pitcher profile sections' });
  await nav.getByRole('link', { name: 'Pitch trends', exact: true }).press('Enter');
  const trends = page.getByRole('region', { name: 'Pitch-specific trends' });
  await expect(trends).toBeFocused();
  const arm = trends.getByRole('img', { name: /Arm Angle by/ });
  const axes = arm.locator('.profile-trend-label:not(.profile-trend-label--date)');
  const scale = await axes.allTextContents();
  expect(scale).toHaveLength(2);
  await trends.getByRole('button', { name: 'Four-Seam Fastball (FF)' }).click();
  await expect(axes).toHaveText(scale);
  const interval = trends.getByRole('group', { name: 'Selected pitch trend interval' });
  await interval.getByRole('button', { name: 'Month' }).click();
  await expect(arm).toHaveAccessibleName(/by month/);
  await expect(axes).toHaveText(scale);
  await expect(page.getByRole('group', { name: 'Arsenal trend interval' }).getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/bucket=month/);
  await trends.getByRole('button', { name: 'Profile sections' }).click();
  await expect(nav).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('missing tracking shows a compact state and sparse outcomes default to the last observed bucket', async ({ page }) => {
  await page.route('**/pitches/profile/summary?*', async route => {
    const response = await route.fetch();
    const payload = await response.json();
    for (const mode of ['game', 'month']) {
      const last = payload.bucketed[mode].filter((row: { pitch_type: string }) => row.pitch_type === 'FS')[0];
      payload.bucketed[mode] = payload.bucketed[mode].filter((row: { pitch_type: string }) => row.pitch_type !== 'FS');
      payload.bucketed[mode].push({ ...last, velocity: null, spin: null, ivb: null, hb: null, arm_angle: null });
    }
    await route.fulfill({ response, json: payload });
  });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS&analysis=Tracking');
  const tracking = page.getByRole('tabpanel', { name: 'Tracking' });
  await expect(tracking.getByText(/No velocity measurements/)).toBeVisible();
  await expect(tracking.locator('svg')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Outcomes' }).click();
  const outcomes = page.getByRole('tabpanel', { name: 'Outcomes' });
  await expect(outcomes.getByText('One observed period; no between-period trend available.')).toBeVisible();
  await expect(outcomes.locator('.profile-outcome-context-grid').getByText('0 pitches', { exact: true })).toHaveCount(0);
});

for (const width of [360, 1280]) {
  test(`expanding an inspected trend keeps the game and Escape restores focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS&analysis=Tracking');
    const panel = page.locator('.profile-trend-panel').filter({ has: page.getByRole('heading', { name: 'Velocity (mph)', exact: true }) });
    const plot = panel.getByRole('img');
    const date = panel.locator('.profile-trend-stat > span');
    const latest = await date.textContent();
    await plot.press('Home');
    const inspected = await date.textContent();
    expect(inspected).not.toBe(latest);
    const expand = panel.getByRole('button', { name: 'Expand Velocity trend chart' });
    await expand.press('Enter');
    await expect(plot).toBeFocused();
    await expect(date).toHaveText(inspected!);
    await expect(page.locator('.profile-trend-panel:visible')).toHaveCount(1);
    if (width === 1280) {
      await expect.poll(() => plot.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.width)).toBeGreaterThan(900);
      const heading = await panel.locator('.chart-heading').boundingBox();
      const chart = await plot.boundingBox();
      expect(heading?.width).toBe(chart?.width);
    }
    await plot.press('ArrowRight');
    await expect(date).not.toHaveText(inspected!);
    const next = await date.textContent();
    const last = await plot.locator('circle').last().evaluate((point: SVGCircleElement) => {
      return new DOMPoint(point.cx.baseVal.value, point.cy.baseVal.value).matrixTransform(point.getScreenCTM()!).toJSON();
    });
    await page.mouse.move(last.x, last.y);
    await expect(date).toHaveText(latest!);
    await page.mouse.move(0, 0);
    await expect(date).toHaveText(next!);
    await plot.press('Escape');
    await expect(expand).toBeFocused();
    await expect(date).toHaveText(next!);
    await expect(page.locator('.profile-trend-panel:visible')).toHaveCount(4);
  });
}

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
  await expect(chart).toHaveAccessibleDescription(/Home and End jump/);
  const readout = page.locator('.profile-trend-panel').first().getByRole('status');
  await chart.focus();
  await expect(readout).toContainText(/Sep 28, 2025: .* miles per hour.*measured count unavailable/);
  await chart.press('Home');
  await expect(readout).toContainText('Mar 28, 2025');
  await chart.press('End');
  await expect(readout).toContainText('Sep 28, 2025');
});

test('the outcomes keyboard readout includes the denominator for each rate and names missing data', async ({ page }) => {
  await page.route('**/pitches/profile/summary?*', async route => {
    const response = await route.fetch();
    const summary = await response.json();
    const game = summary.bucketed.game.find((row: { bucket: string; pitch_type: string }) => row.bucket === '2025-09-28' && row.pitch_type === 'FS');
    expect(game).toBeTruthy();
    game.contacted_count = 0;
    await route.fulfill({ response, json: summary });
  });
  await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS&analysis=Outcomes');
  const plot = page.getByRole('img', { name: /Outcomes by game/ });
  await expect(plot).toHaveAccessibleDescription(/Left and right arrow keys/);
  const status = page.locator('#profile-analysis-outcomes .profile-time-chart').getByRole('status');
  await plot.focus();
  await expect(status).toContainText('Sep 28, 2025');
  await expect(status).toContainText('Hard Hit: no measurement');
  await plot.press('Home');
  await expect(status).toContainText('Mar 28, 2025');
  await expect(status).toContainText('Whiffs / pitch: 5.9 percent, based on 34 pitches');
  await expect(status).toContainText(/Zone: .* percent, based on \d+ located pitches/);
  await expect(status).toContainText('Hard Hit: 26.7 percent, based on 15 tracked contacts');
  await plot.press('End');
  await expect(status).toContainText('Sep 28, 2025');
});

test('touch pins the actual game on a narrow trend and keeps the outcome details in sync', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 800 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS&analysis=Outcomes');
    const plot = page.getByRole('img', { name: /Outcomes by game/ });
    const key = page.locator('#profile-analysis-outcomes .profile-time-key line');
    await expect(key).toHaveCount(3);
    expect(await key.evaluateAll(lines => lines.map(line => line.getAttribute('stroke-dasharray')))).toEqual([null, '6 4', '2 4']);
    expect(new Set(await key.evaluateAll(lines => lines.map(line => getComputedStyle(line).stroke))).size).toBe(3);
    const first = plot.locator('circle').first();
    await first.scrollIntoViewIfNeeded();
    const point = await first.evaluate((node: SVGCircleElement) => new DOMPoint(node.cx.baseVal.value, node.cy.baseVal.value).matrixTransform(node.getScreenCTM()!).toJSON());
    await page.touchscreen.tap(point.x, point.y);
    const outcome = page.locator('.profile-outcome-context');
    await expect(outcome).toContainText('Mar 28, 2025');
    await expect(page.locator('#profile-analysis-outcomes .profile-time-inspector')).toContainText('Whiffs / pitch: 5.9%');
    await expect(plot.locator('circle.is-active').first()).toHaveAttribute('cx', (await first.getAttribute('cx'))!);
    await page.getByRole('heading', { name: 'Selected Game', exact: true }).tap();
    await expect(outcome).toContainText('Mar 28, 2025');
    await plot.press('End');
    await expect(outcome).toContainText('Sep 28, 2025');
    await page.mouse.move(0, 0);
    await expect(outcome).toContainText('Sep 28, 2025');
    await page.setViewportSize({ width: 768, height: 900 });
    const cells = outcome.locator('.profile-outcome-context-grid > div');
    expect(await cells.evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().top)).size)).toBe(1);
  } finally {
    await context.close();
  }
});

test('pitcher search accepts comma-order names and requires a choice for multiple matches', async ({ page }) => {
  await page.goto('/?view=profile');
  const field = page.getByRole('combobox', { name: 'Pitcher' });
  await field.fill('Webb');
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.filter({ hasText: 'Logan Webb' })).toBeVisible();
  await expect(options.filter({ hasText: 'Jacob Webb' })).toBeVisible();
  await field.press('Enter');
  await expect(field).toHaveValue('Webb');
  await expect(page.locator('.profile-arsenal-row')).toHaveCount(0);
  await expect(page).not.toHaveURL(/pitcher_id=/);
  await field.fill('Webb, Log');
  await field.press('Enter');
  await expect(page.locator('.profile-hero h3')).toContainText('Logan Webb');
  await expect(page).toHaveURL(/pitcher_id=657277/);
});
