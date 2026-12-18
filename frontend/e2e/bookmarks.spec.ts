import { test, expect } from '@playwright/test';

test('workspace navigation can open a new tab on the applied research scope', async ({ page, context }) => {
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&mode=whiffs&tab=locations');
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Edit Search' }).click();
  await page.locator('select[name=season]').selectOption('2024');
  const nav = page.getByRole('navigation', { name: 'Relay views' });
  const explorer = nav.getByRole('link', { name: 'Pitch Explorer' });
  await expect(explorer).toHaveAttribute('href', /season=2025.*pitch_type=FS.*mode=whiffs.*tab=locations/);
  const [copy] = await Promise.all([context.waitForEvent('page'), explorer.click({ modifiers: ['ControlOrMeta'] })]);
  await expect(copy.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(copy.locator('.explorer-search-bar')).toContainText('2025');
  await expect(page.locator('select[name=season]')).toHaveValue('2024');
  await copy.close();
  await nav.getByRole('link', { name: 'Home' }).click();
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
});

test('a bookmark restores the applied Explorer scope without replaying Ask Relay', async ({ page }) => {
  await page.goto('/?view=explorer&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&mode=whiffs&tab=locations');
  const bookmark = page.getByRole('button', { name: 'Bookmark research view' });
  await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Edit Search' }).click();
  await page.locator('select[name=season]').selectOption('2024');
  await expect(page.getByText('Unapplied changes')).toBeVisible();
  await bookmark.click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Bookmarked views' });
  const item = list.getByRole('link', { name: /Kevin Gausman.*2025/ });
  await expect(item).toHaveAttribute('href', /season=2025.*pitch_type=FS.*mode=whiffs.*tab=locations/);
  let parses = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/query') parses++; });
  await item.click();
  await expect(page.getByRole('tab', { name: 'Locations' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Whiffs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await list.getByRole('button', { name: /Remove bookmark/ }).click();
  await expect(list).toHaveCount(0);
  expect(parses).toBe(0);
});

test('bookmarks pin the selected profile pitch and team year', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/?view=profile&pitcher_name=Kevin+Gausman&season=2025&pitch_type=FS&analysis=Tracking');
  await page.getByRole('button', { name: 'Bookmark research view' }).click();
  await page.goto('/?view=teams&team=TOR');
  await expect(page).toHaveURL(/team=TOR&season=\d{4}/);
  await page.getByRole('button', { name: 'Bookmark research view' }).click();
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Bookmarked views' });
  await expect(list.getByRole('link', { name: /Kevin Gausman/ })).toHaveAttribute('href', /season=2025.*pitch_type=FS.*analysis=Tracking/);
  await expect(list.getByRole('link', { name: /Toronto Blue Jays/ })).toHaveAttribute('href', /team=TOR&season=\d{4}/);
  await page.getByRole('link', { name: 'Saved & recent' }).press('Enter');
  await expect(page.getByRole('group', { name: 'Saved and recent research' })).toBeFocused();
  await expect(page).not.toHaveURL(/#home-research-library/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
