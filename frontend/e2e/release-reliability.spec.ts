import { expect, test, type Page } from '@playwright/test';

async function ask(page: Page, question: string) {
  await page.goto('/');
  await expect(page.locator('.index-table tbody tr').first()).toBeVisible();
  const input = page.locator('#ask-relay-question');
  await input.fill(question);
  await input.press('Enter');
}

test('unmatched names and unsupported date scopes never open a substitute result', async ({ page }) => {
  for (const question of ['Greg Maddux profile', 'Stephen Strasburg profile', 'Kevin Gausman profile in August 2025']) {
    await ask(page, question);
    await expect(page.locator('.ask-relay-panel .inline-note')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.home-answer-card, .query-library-item')).toHaveCount(0);
  }
});

test('a stale saved parse is rechecked before opening a different pitcher', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('relay.savedQueries', JSON.stringify([{
    id: 'old', query: 'Greg Maddux profile', skill: 'open_pitcher_profile', view: 'profile',
    args: { pitcher_name: 'Greg Weissert' },
  }])));
  await page.goto('/');
  await page.locator('.query-library-button').filter({ hasText: 'Greg Maddux' }).click();
  await expect(page.locator('.ask-relay-panel .inline-note')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('the four example buttons submit their actual text and have the same result when typed', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/query') requests.push(request.postDataJSON().query);
  });
  const results = ['.profile-arsenal-row.is-active', '.home-answer-card .location-chart-heading',
    '#relay-arsenal-summary tbody tr:first-child', '.compare-result-header'];
  for (const [index, selector] of results.entries()) {
    await page.goto('/');
    const button = page.locator('.query-examples button').nth(index);
    const question = await button.locator('strong').innerText();
    await button.click();
    const result = page.locator(selector);
    await expect(result).toBeVisible();
    expect(requests.at(-1)).toBe(question);
    const location = page.url();
    const content = await result.textContent();
    expect(content).toBeTruthy();
    if (index === 0) expect(content).toContain('Splitter');
    if (index === 1) {
      expect(content).toContain('In bounds:');
      await expect(page.locator('.home-answer-card canvas')).toBeVisible();
    }
    if (index === 2) expect(content).toMatch(/Sinker.*732/s);
    await ask(page, question);
    await expect(result).toBeVisible();
    await expect(page).toHaveURL(location);
    expect(await result.textContent()).toBe(content);
  }
  expect(requests).toHaveLength(8);
});

for (const [question, endpoint, form, loading, edit] of [
  ['Tarik Skubal pitch mix in August 2025', 'pitches', '#explorer-search-form', 'Loading pitch results', 'Edit Search'],
  ['Skubal vs Gausman 2025', 'pitch-options', '#compare-setup', 'Loading comparison', 'Edit Comparison'],
  ['How did Tarik Skubal change?', 'compare/pitcher', '#compare-setup', 'Loading comparison', 'Edit Comparison'],
]) {
  test(`Ask Relay skips setup while loading ${question}`, async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/${endpoint}?*`, async route => { await held; await route.continue(); });
    await page.addInitScript(selector => {
      const checkFrame = () => {
        if (document.querySelector(selector)?.getClientRects().length) {
          document.documentElement.dataset.setupFlashed = 'true';
          return;
        }
        requestAnimationFrame(checkFrame);
      };
      requestAnimationFrame(checkFrame);
    }, form);
    try {
      await ask(page, question);
      await expect(page.getByRole('status', { name: loading })).toBeVisible();
      await expect(page.locator('.applied-query-context')).toContainText(question);
      await expect(page.locator(form)).toBeHidden();
    } finally { release(); }
    const button = page.getByRole('button', { name: edit, exact: true });
    await expect(button).toBeVisible();
    await expect(page.locator(form)).toBeHidden();
    expect(await page.locator('html').getAttribute('data-setup-flashed')).toBeNull();
    await button.click();
    await expect(page.locator(form)).toBeVisible();
  });
}

test('Ask Relay restores editable filters for empty results and date lookup failures', async ({ page }) => {
  await ask(page, 'Tarik Skubal pitch mix in January 2025');
  await expect(page.getByText('No pitches matched the applied search.')).toBeVisible();
  await expect(page.locator('#explorer-search-form')).toBeVisible();
  await page.route('**/pitch-options?*', route => route.fulfill({ status: 503 }));
  await ask(page, 'Skubal vs Gausman 2025');
  await expect(page.getByText(/could not load season dates/)).toBeVisible();
  await expect(page.locator('#compare-setup')).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading comparison' })).toBeHidden();
});

test('opting into AI cannot block the dated Skubal pitch mix', async ({ page }) => {
  await page.route('**/query/capabilities', route => route.fulfill({ json: { cloudflare_enabled: true } }));
  await page.goto('/');
  await expect(page.locator('.index-table tbody tr').first()).toBeVisible();
  await page.getByRole('checkbox', { name: /Allow hosted AI/ }).check();
  const input = page.locator('#ask-relay-question');
  await input.fill('What was Tarik Skubal reaching for with two strikes against lefties in August 2025?');
  const parsed = page.waitForResponse('**/query');
  await input.press('Enter');
  const response = await parsed;
  expect(response.request().postDataJSON().allow_cloud).toBe(true);
  expect(await response.json()).toMatchObject({
    parser: 'rule_based', skill: 'summarize_arsenal',
    args: { focus: 'arsenal', strikes: 2, batter_hand: 'L', start_date: '2025-08-01', end_date: '2025-08-31' },
  });
  await expect(page.locator('.explorer-search-bar')).toContainText('29 pitches');
  const arsenal = page.getByRole('region', { name: 'Arsenal summary metrics' });
  await expect(arsenal).toBeVisible();
  await expect(arsenal.locator('tbody tr').first().locator('td').first()).toContainText('12');
});

test('month and ISO ranges reach Explorer, survive reload and agree with the demo', async ({ page }) => {
  for (const dates of ['in August 2025', '2025-08-01 to 2025-08-31']) {
    await ask(page, 'Tarik Skubal sliders ' + dates);
    const bar = page.locator('.explorer-search-bar');
    await expect(bar).toContainText('66 pitches');
    await expect(bar).toContainText('August 1, 2025 - August 31, 2025');
    await expect(page).toHaveURL(/start_date=2025-08-01.*end_date=2025-08-31/);
    await page.reload();
    await expect(bar).toContainText('66 pitches');
    await expect(page.locator('#relay-arsenal-summary')).toContainText('66 matching pitches');
  }
});

test('full calendar months remain editable beyond the last recorded game', async ({ page }) => {
  await ask(page, 'Kevin Gausman pitches in September 2026');
  const bar = page.locator('.explorer-search-bar');
  await expect(bar).toContainText('September 30, 2026');
  await bar.getByRole('button', { name: 'Edit Search' }).click();
  const end = page.locator('input[name=end_date]');
  await expect(end).toHaveValue('2026-09-30');
  expect(await end.evaluate((field: HTMLInputElement) => field.validity.valid)).toBe(true);
  await end.fill('2026-08-31');
  expect(await end.evaluate((field: HTMLInputElement) => field.validity.rangeUnderflow)).toBe(true);
  await end.fill('2026-09-30');
  await page.locator('input[name=start_date]').fill('2026-09-23');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(bar).toContainText('101 pitches');

  await page.goto('/?view=compare&pitcher_id=592332&a_start=2025-09-01&a_end=2025-09-30&b_start=2026-09-01&b_end=2026-09-23');
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
  await page.getByRole('button', { name: 'Custom dates' }).click();
  await page.locator('input[name=b_end]').fill('2026-09-30');
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page).toHaveURL(/b_end=2026-09-30/);
});

test('whiff searches match the full season profile, including blocked whiffs', async ({ page, request }) => {
  const profile = await (await request.get('/pitches/profile/summary?pitcher_id=669373&season=2025')).json();
  const whiffs = profile.arsenal.reduce((n: number, pitch: { whiffs: number }) => n + pitch.whiffs, 0);
  expect(whiffs).toBe(474);
  await ask(page, 'Tarik Skubal 2025 whiffs');
  await expect(page.locator('.explorer-search-bar')).toContainText(whiffs + ' pitches');
  await expect(page.locator('.explorer-applied-restrictions')).toContainText('Whiffs');
  await expect(page).toHaveURL(/description=whiffs/);
});

test('the strike zone counts a missed bunt as a whiff, consistent with the profile', async ({ page }) => {
  await page.route('**/pitches?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.results = [{ ...body.results[0], description: 'missed_bunt', plate_x: 0, plate_z: 2.5 }];
    body.count = 1;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=locations');
  await expect(page.getByRole('region', { name: 'Strike Zone' })).toContainText('1 of 1 located pitch');
  await page.locator('.zone-bucket').nth(4).dispatchEvent('click');
  const panel = page.locator('.zone-inspection .selection-panel');
  await expect(panel.getByText('Whiffs / pitch', { exact: true }).locator('..')).toContainText('100.0%');
});

test('partial counts have a visible restriction, editable control and removable chip', async ({ page }) => {
  await ask(page, 'Kevin Gausman 2026 with two strikes');
  const bar = page.locator('.explorer-search-bar');
  await expect(bar).toContainText('974 pitches');
  await expect(bar).toContainText('Strikes: 2');
  await bar.getByRole('button', { name: 'Edit Search' }).click();
  const count = page.locator('select[name=count]');
  await expect(count.locator('option:checked')).toHaveText('2 strikes');
  await page.getByRole('button', { name: 'Strikes: 2' }).click();
  await expect(count).toHaveValue('');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(bar).toContainText('3,003 pitches');
  await expect(page).not.toHaveURL(/strikes=/);
});

test('removing From on a single game removes the game ID, changes the label and broadens the result', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_id=592332&season=2026');
  const bar = page.locator('.explorer-search-bar');
  await bar.getByRole('button', { name: 'Edit Search' }).click();
  const games = page.locator('select[name=single_game]');
  const game = games.locator('option[value^="2026-09-23#"]');
  await expect(game).toHaveCount(1);
  await games.selectOption(await game.getAttribute('value') as string);
  const submit = page.getByRole('button', { name: 'Search', exact: true });
  await submit.click();
  await expect(bar).toContainText('101 pitches');
  await expect(page).toHaveURL(/game_pk=/);
  await expect(games).toBeVisible();
  await page.getByRole('button', { name: /From: 2026-09-23/ }).click();
  await expect(games).toHaveValue('');
  await submit.click();
  await expect(bar).toContainText('3,003 pitches');
  await expect(bar).toContainText('Through September 23, 2026');
  await expect(page).not.toHaveURL(/single_game=|game_pk=|start_date=/);
});

test('both ends of matched seasons use the common elapsed span, including a one-day season', async ({ page }) => {
  for (const years of ['2025 vs 2026', '2026 vs 2025']) {
    await ask(page, 'Compare Matt Waldron ' + years + ' same span');
    await expect(page.locator('.compare-result-header')).toBeVisible();
    const filters = new URL(page.url()).searchParams;
    expect(filters.get('a_start')).toBe(filters.get('a_end'));
    expect(filters.get('b_start')).toBe(filters.get('b_end'));
    expect([filters.get('a_start'), filters.get('b_start')].sort()).toEqual(['2025-06-30', '2026-04-17']);
  }
});

test('real doubleheaders stay separate through Explorer, Compare, reload and swapping', async ({ page }) => {
  await page.goto('/?view=profile&pitcher_id=640448&season=2022');
  await expect(page.locator('.profile-hero')).toContainText('66 games');
  await page.getByRole('link', { name: 'Open Explorer' }).click();
  await page.getByRole('button', { name: 'Edit Search' }).click();
  await page.locator('select[name=pitch_type]').selectOption('');
  const game = page.locator('select[name=single_game]');
  await expect(game.locator('option[value^="2022-06-17#"]')).toHaveCount(2);
  await game.selectOption('2022-06-17#662580');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.explorer-search-bar')).toContainText('12 pitches');
  await page.reload();
  await expect(page.locator('.explorer-search-bar')).toContainText('12 pitches');
  await page.goto('/?view=compare&pitcher_id=640448&a_start=2022-06-17&a_end=2022-06-17&b_start=2022-06-17&b_end=2022-06-17');
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
  await page.getByRole('button', { name: 'Custom dates' }).click();
  await page.locator('select[name=a_game]').selectOption('2022-06-17#662580');
  await page.locator('select[name=b_game]').selectOption('2022-06-17#662502');
  await page.locator('form.compare-workflow').getByRole('button', { name: 'Compare', exact: true }).click();
  const row = page.locator('.compare-context tbody tr').first().locator('td');
  await expect(row.nth(0)).toHaveText('12');
  await expect(row.nth(1)).toHaveText('22');
  await page.reload();
  await expect(row.nth(0)).toHaveText('12');
  await page.getByRole('button', { name: 'Swap comparison sides' }).click();
  await expect(row.nth(0)).toHaveText('22');
  await expect(row.nth(1)).toHaveText('12');
  await expect(page.locator('.matchup-side--a')).toContainText('#662502');
});

test('an unsupported profile request exposes the real pitches without substituting one', async ({ page }) => {
  await ask(page, 'Kevin Gausman curveball profile 2025');
  await expect(page.locator('.profile-missing-pitch')).toContainText('Curveball');
  await expect(page.locator('.profile-arsenal-row.is-active')).toHaveCount(0);
  await page.locator('.profile-arsenal-table').getByRole('button', { name: 'Splitter (FS)' }).click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await expect(page).toHaveURL(/pitch_type=FS/);
});

test('a deep link only populates the active workspace, even with storage disabled', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage unavailable', 'SecurityError'); },
  }));
  await page.goto('/?view=explorer&pitcher_id=592332&pitcher_name=Kevin+Gausman&season=2026');
  await expect(page.locator('.explorer-search-bar')).toContainText('3,003 pitches');
  await page.getByRole('navigation', { name: 'Relay views' }).getByRole('link', { name: 'Pitcher Profile' }).click();
  await expect(page.locator('#profile-pitcher-search')).toHaveValue('');
  await expect(page).toHaveURL(/\?view=profile$/);
  await page.goBack();
  await expect(page.locator('.explorer-search-bar')).toContainText('3,003 pitches');
});
