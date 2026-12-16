import { test, expect } from '@playwright/test';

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
