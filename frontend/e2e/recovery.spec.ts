import { expect, test, type Route } from '@playwright/test';

const profile = '/?view=profile&pitcher_id=592332&season=2025&pitch_type=FS';

test('a missing view module preserves navigation and a reload restores the linked research', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const profileModule = '**/assets/PitcherProfileView-*.js';
  let attempts = 0;
  await page.route(profileModule, route => {
    attempts++;
    return route.abort('failed');
  });
  await page.goto(profile);
  await expect(page.getByText('Research view could not load')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload Relay' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.getByRole('navigation').getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('region', { name: 'Pitcher index' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Research view could not load')).toBeVisible();
  await page.unroute(profileModule);
  await page.getByRole('button', { name: 'Reload Relay' }).click();
  await expect(page.locator('.profile-hero')).toContainText('Kevin Gausman | 2025');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  expect(attempts).toBeGreaterThan(0);
});

test('a missing chart module does not replace the question, pitcher index or other answers', async ({ page }) => {
  await page.route('**/assets/PitchHeatmap-*.js', route => route.abort('failed'));
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'What do you want to see?' });
  const question = 'Kevin Gausman splitter heatmap 2025';
  await input.fill(question);
  await input.press('Enter');
  const answer = page.locator('.home-answer-card').filter({ hasText: question });
  await expect(answer.getByRole('alert')).toContainText('Answer chart could not load');
  await expect(answer.getByRole('button', { name: 'Open Full Explorer' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pitcher index' })).toBeVisible();

  const nextQuestion = 'Where did Kevin Gausman locate his splitter against right-handed batters in 2024?';
  await input.fill(nextQuestion);
  await input.press('Enter');
  await expect(page.locator('.home-answer-card').filter({ hasText: nextQuestion }).getByRole('region', { name: 'Strike Zone' })).toBeVisible();
  await expect(answer.getByRole('alert')).toBeVisible();
});

test('the HTML shell revalidates while only available versioned assets are immutable', async ({ request }) => {
  const shell = await request.get(profile);
  expect(shell.headers()['cache-control']).toBe('no-cache');
  const asset = (await shell.text()).match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
  expect(asset).toBeTruthy();
  const chunk = await request.get(asset!);
  expect(chunk.ok()).toBeTruthy();
  expect(chunk.headers()['cache-control']).toContain('immutable');
  const missing = await request.get('/assets/no-longer-in-this-build.js');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['cache-control']).toBe('no-store');
});

test('the demo distinguishes a dropped connection from an empty dataset', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/pitchers', route => route.abort('internetdisconnected'));
  await page.route('**/cache/metadata', route => route.abort('internetdisconnected'));
  await page.goto('/');
  const status = page.locator('.cache-status');
  await expect(status).toContainText('Check your connection');
  await expect(page.getByText('No pitchers are cached.')).toHaveCount(0);
  await expect(page.getByText('No pitchers match this search.')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Pitcher index' }).getByRole('table')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.unroute('**/pitchers');
  await page.unroute('**/cache/metadata');
  await status.getByRole('button', { name: 'Retry pitcher index' }).click();
  await expect(page.getByRole('button', { name: 'Explore Kevin Gausman' })).toBeVisible();
  await expect(status).toHaveCount(0);
});

test('a linked profile recovers when the pitcher index becomes available', async ({ page }) => {
  let unavailable = true;
  await page.route('**/pitchers', route => unavailable ? route.fulfill({ status: 503 }) : route.continue());
  await page.goto(profile);
  await expect(page.getByText('Pitcher index unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('The pitcher in this link is not in the current cache.', { exact: false })).toHaveCount(0);
  unavailable = false;
  await page.getByRole('button', { name: 'Retry pitcher index' }).click();
  await expect(page.locator('.profile-hero')).toContainText('Kevin Gausman | 2025');
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await expect(page.locator('.cache-status')).toHaveCount(0);
});

test('a failed coverage refresh keeps the last successful pitcher rows and facts', async ({ page }) => {
  await page.goto('/?view=data');
  const coverage = page.getByRole('region', { name: 'Coverage by season' });
  const g = coverage.getByRole('link', { name: 'Open Kevin Gausman, 2025', exact: true });
  await expect(g).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh coverage' })).toBeEnabled();
  const facts = page.locator('.coverage-facts');
  const before = await facts.innerText();
  const fail = (route: Route) => route.fulfill({ status: 503 });
  await page.route('**/pitchers', fail);
  await page.route('**/cache/metadata', fail);
  await page.getByRole('button', { name: 'Refresh coverage' }).click();
  await expect(page.getByText('Showing last loaded pitcher index')).toBeVisible();
  await expect(page.getByText('Snapshot details could not be refreshed.', { exact: false })).toBeVisible();
  await expect(g).toBeVisible();
  expect(await facts.innerText()).toBe(before);
  await g.click();
  await expect(page.locator('.profile-arsenal-row').first()).toBeVisible();
});

test('a missing cache is distinct from an empty successful index and hides internal paths', async ({ page }) => {
  let missing = true;
  await page.route('**/pitchers', route => missing ? route.fulfill({ status: 404, json: { detail: 'Statcast parquet file not found: C:\\private\\data.parquet' } }) :
    route.fulfill({ json: { results: [] } }));
  await page.goto('/');
  await expect(page.getByText('The Statcast cache is unavailable.', { exact: false })).toBeVisible();
  await expect(page.getByText('data.parquet', { exact: false })).toHaveCount(0);
  await expect(page.getByText('No pitchers are cached.')).toHaveCount(0);
  missing = false;
  await page.getByRole('button', { name: 'Retry pitcher index' }).click();
  await expect(page.getByText('No pitchers are cached.')).toBeVisible();
  await expect(page.locator('.cache-status')).toHaveCount(0);
});

test('a pitcher cache without club fields is not presented as a missing team season', async ({ page }) => {
  await page.route('**/teams', route => route.fulfill({ json: { results: [], missing_fields: ['inning_topbot'] } }));
  await page.goto('/?view=teams&team=TOR&season=2025');
  await expect(page.getByText('This cache does not contain the fields needed for team coverage.')).toBeVisible();
  await expect(page.getByText('No cached pitches for this club and season.')).toHaveCount(0);
  await page.goto('/?view=data');
  const matrix = page.getByRole('region', { name: 'Coverage by season' });
  await matrix.getByRole('button', { name: 'By team' }).click();
  await expect(matrix.getByText('This cache does not contain the fields needed for team coverage.')).toBeVisible();
});

test('an unavailable profile season does not report zero pitches and retries in place', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let fail = true;
  await page.route('**/pitches/profile/summary?*', route => fail ? route.fulfill({ status: 503 }) : route.continue());
  await page.goto(profile);
  const retry = page.getByRole('button', { name: 'Retry season' });
  await expect(retry).toBeVisible();
  await expect(page.locator('.profile-hero')).not.toContainText('0 pitches');
  await expect(page).toHaveURL(/season=2025.*pitch_type=FS/);
  fail = false;
  await retry.click();
  await expect(page.locator('.profile-arsenal-row.is-active')).toContainText('Splitter');
  await expect(retry).toHaveCount(0);
});

test('a failed Explorer rerun preserves the applied rows and retries the attempted scope', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_id=592332&season=2025&tab=log');
  await expect(page.locator('.table-disclosure-bar')).toContainText('3,030 pitches');
  await page.getByRole('button', { name: 'Edit Search' }).click();
  await page.locator('select[name=season]').selectOption('2024');
  let fail = true;
  await page.route('**/pitches?*', route => fail ? route.fulfill({ status: 503 }) : route.continue());
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Retry search' });
  await expect(retry).toBeVisible();
  await expect(page).toHaveURL(/season=2025/);
  await expect(page.locator('.table-disclosure-bar')).toContainText('3,030 pitches');
  fail = false;
  await retry.click();
  await expect(page).toHaveURL(/season=2024/);
  await expect(page.locator('.table-disclosure-bar')).toContainText('2,868 pitches');
});
