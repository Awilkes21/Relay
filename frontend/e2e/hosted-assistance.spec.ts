import { expect, test, type Page, type Route } from '@playwright/test';
import type { RelaySkillCall } from '../src/api';

const enabled = (route: Route) => route.fulfill({ json: { cloudflare_enabled: true } });
const question = 'Where did Kevin Gausman locate his splitter?';
const answer: RelaySkillCall = {
  skill: 'search_pitches', args: { pitcher_name: 'Kevin Gausman', focus: 'strike_zone' }, warnings: [],
};

async function mockRelay(page: Page, capabilities: (route: Route) => Promise<void>, ...answers: RelaySkillCall[]) {
  const checks: string[] = [];
  const requests: unknown[] = [];
  await page.route('**/health', route => route.fulfill({ json: { status: 'ok' } }));
  await page.route('**/cache/metadata', route => route.fulfill({ json: { seasons: [2025], pitcher_count: 1 } }));
  await page.route('**/pitchers', route => route.fulfill({ json: { count: 1, results: [{
    pitcher: 592332, player_name: 'Gausman, Kevin', seasons: [2025], pitch_count: 1,
    first_game_date: '2025-04-01', last_game_date: '2025-04-01',
  }] } }));
  await page.route('**/pitches?*', route => route.fulfill({ json: {
    count: 1, total_count: 1, results: [{ pitch_type: 'FS', plate_x: 0, plate_z: 2, description: 'called_strike' }],
  } }));
  await page.route('**/query/capabilities', route => {
    checks.push(route.request().method());
    return capabilities(route);
  });
  await page.route('**/query', route => {
    const reply = answers[requests.length] ?? { skill: 'search_pitches', args: {}, warnings: ['Name a pitcher.'] };
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: reply });
  });
  const panel = page.getByRole('region', { name: 'Ask Relay' });
  const optIn = panel.getByRole('checkbox', { name: /Allow hosted AI/ });
  const input = panel.getByRole('textbox');
  return { checks, requests, panel, optIn, input };
}

test('Home sends only current opt-in and labels the actual parser, including fallback', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => localStorage.setItem('relay.theme', 'dark'));
  const { checks, requests, panel, optIn, input } = await mockRelay(page, enabled,
    { ...answer, parser: 'ollama' }, { ...answer, parser: 'cloudflare' },
    { ...answer, parser: 'rule_based', warnings: ['Hosted AI unavailable.'] });
  await page.goto('/');
  await expect(optIn).toBeVisible();
  await expect(optIn).not.toBeChecked();
  await expect(optIn).toHaveAccessibleName(/may send your question to Cloudflare to interpret it/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('.index-table tbody tr').first()).toBeVisible();
  await input.fill(question);
  await input.press('Enter');
  await expect(panel).toContainText('Last question | Local model');
  await expect(input).toBeEditable();
  await optIn.press('Space');
  await expect(optIn).toBeChecked();
  await input.press('Enter');
  await expect(panel).toContainText('Last question | Cloudflare model');
  await expect(input).toBeEditable();
  await input.press('Enter');
  await expect(panel).toContainText('Last question | Built-in parser');
  await expect(panel).toContainText('Hosted AI unavailable.');
  await expect(input).toBeEditable();
  expect(requests).toEqual([{ query: question }, { query: question, allow_cloud: true }, { query: question, allow_cloud: true }]);
  expect(checks).toEqual(['GET']);
  await page.reload();
  await expect(optIn).toBeVisible();
  await expect(optIn).not.toBeChecked();
});

test('capabilities load once on Home, never blocking questions or replaying them', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const { checks, requests, panel, optIn, input } = await mockRelay(page, async route => {
    await held;
    await enabled(route);
  });
  await page.goto('/?view=profile');
  await expect(page.locator('#profile-pitcher-search')).toBeVisible();
  expect(checks).toEqual([]);
  const nav = page.getByRole('navigation', { name: 'Relay views' });
  await nav.getByRole('link', { name: 'Home' }).click();
  try {
    await expect.poll(() => checks).toEqual(['GET']);
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    await input.fill(question);
    await input.press('Enter');
    await expect(panel).toContainText('Name a pitcher.');
  } finally { release(); }
  await expect(optIn).toBeVisible();
  await expect(optIn).not.toBeChecked();
  await nav.getByRole('link', { name: 'Pitcher Profile' }).click();
  await expect(page.getByRole('region', { name: 'Ask Relay' })).toBeHidden();
  await nav.getByRole('link', { name: 'Home' }).click();
  await optIn.check();
  await panel.getByText('Example questions', { exact: true }).click();
  const example = panel.getByRole('group', { name: 'Example questions' }).getByRole('button', { name: /reach for with two strikes/ });
  const text = await example.locator('strong').innerText();
  await example.click();
  await expect.poll(() => requests).toEqual([{ query: question }, { query: text, allow_cloud: true }]);
  expect(checks).toEqual(['GET']);
});

test('saved questions use current consent for re-parsing and reuse cached results without forwarding', async ({ page }) => {
  const { requests, panel, optIn, input } = await mockRelay(page, enabled);
  await page.addInitScript(() => {
    const saved = { skill: 'open_pitcher_profile', view: 'profile', parser: 'cloudflare', args: { pitcher_name: 'Kevin Gausman' } };
    localStorage.setItem('relay.savedQueries', JSON.stringify([
      { ...saved, id: 'old', query: 'Old profile', allow_cloud: true },
      { ...saved, id: 'cached', query: 'Cached profile', version: 2 },
    ]));
  });
  await page.route('**/pitches/profile/summary?*', route => route.fulfill({ json: {
    pitch_count: 0, metrics: {}, arsenal: [], bucketed: { game: [], month: [] },
  } }));
  await page.goto('/');
  const saved = page.getByRole('region', { name: 'Saved questions' });
  const old = saved.getByRole('button', { name: /^Old profile/ });
  await expect(page.locator('.index-table tbody tr').first()).toBeVisible();
  await expect(optIn).toBeVisible();
  await expect(optIn).not.toBeChecked();
  await old.click();
  await expect(page.getByText('Name a pitcher.')).toBeVisible();
  expect(requests).toEqual([{ query: 'Old profile' }]);
  await optIn.check();
  await old.click();
  await expect(old).toBeEnabled();
  await optIn.uncheck();
  await saved.getByRole('button', { name: /^Cached profile/ }).click();
  await expect(page.locator('#profile-pitcher-search')).toHaveValue('Kevin Gausman');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(panel).toContainText('Last question | Cloudflare model');
  await expect(optIn).not.toBeChecked();
  expect(requests).toEqual([{ query: 'Old profile' }, { query: 'Old profile', allow_cloud: true }]);
  await expect(input).toBeEditable();
  await input.press('Enter');
  await expect(panel).toContainText('Name a pitcher.');
  expect(requests.at(-1)).toEqual({ query: 'Cached profile' });
});

for (const [state, response] of [
  ['disabled', { json: { cloudflare_enabled: false } }],
  ['invalid', { json: { cloudflare_enabled: 'true' } }],
  ['older HTML server', { contentType: 'text/html', body: '<!doctype html><title>Relay</title>' }],
  ['unavailable', { status: 503, json: { cloudflare_enabled: true } }],
] as const) {
  test(`Ask Relay stays unchanged when capabilities are ${state}`, async ({ page }) => {
    const { checks, requests, panel, input } = await mockRelay(page, route => route.fulfill(response));
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    const loaded = page.waitForResponse('**/query/capabilities');
    await page.goto('/');
    await loaded;
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await input.fill(question);
    await input.press('Enter');
    await expect(panel).toContainText('Name a pitcher.');
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    await expect(panel.getByRole('alert')).toHaveCount(0);
    expect(checks).toEqual(['GET']);
    expect(requests).toEqual([{ query: question }]);
    expect(errors).toEqual([]);
  });
}
