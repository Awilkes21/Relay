import { expect, test, type Page } from '@playwright/test';

const matchup = '/?view=compare&pitcher_id=669373&pitcher_name=Tarik+Skubal&b_pitcher_id=694973'
  + '&a_start=2025-04-01&a_end=2025-06-01&b_start=2025-05-01&b_end=2025-07-01';
const dateKeys = ['a_start', 'a_end', 'b_start', 'b_end'] as const;

async function openSetup(page: Page) {
  await page.goto(matchup);
  await page.getByRole('button', { name: 'Edit Comparison' }).click();
  return page.locator('#compare-setup');
}

function nextComparison(page: Page) {
  return page.waitForResponse(response =>
    new URL(response.url()).pathname === '/compare/pitcher' && response.ok());
}

test('changing the shared season drafts both new ranges without changing the applied matchup', async ({ page }) => {
  const setup = await openSetup(page);
  const season = setup.getByLabel('Shared season');
  const result = page.locator('.compare-result-header');
  const preview = setup.locator('.compare-period-preview dd');

  await season.selectOption('2025');
  await setup.getByRole('button', { name: 'Use full season' }).click();
  await expect(preview).toHaveText([/2025/, /2025/]);
  await season.selectOption('2024');
  await expect(preview).toHaveText([/2024/, /2024/]);
  await expect(result.locator('.matchup-periods dd')).toHaveText([/Apr 1.*Jun 1.*2025/, /May 1.*Jul 1.*2025/]);
  await expect(page).toHaveURL(/a_start=2025-04-01/);
  await expect(page.getByText('Results and links still use the applied comparison.')).toBeVisible();

  await page.getByRole('button', { name: 'Discard edits' }).click();
  await expect(season).toHaveValue('2025');
  await expect(preview).toHaveText([/Apr 1.*Jun 1.*2025/, /May 1.*Jul 1.*2025/]);
  await season.selectOption('2024');

  const draftedDates = await Promise.all(dateKeys.map(key => setup.locator(`input[name=${key}]`).inputValue()));
  draftedDates.forEach(date => expect(date).toMatch(/^2024-/));
  const response = nextComparison(page);
  await setup.getByRole('button', { name: 'Compare', exact: true }).click();
  const params = new URL((await response).url()).searchParams;
  expect(dateKeys.map(key => params.get(key))).toEqual(draftedDates);
  await expect(result.locator('.matchup-periods dd')).toHaveText([/2024/, /2024/]);
  await expect(page).toHaveURL(/a_start=2024-/);
});

test('switching modes preserves a custom matchup with dates in different seasons', async ({ page }) => {
  const setup = await openSetup(page);
  const customDates = ['2024-04-05', '2024-06-01', '2025-05-02', '2025-07-01'];
  const inputs = dateKeys.map(key => setup.locator(`input[name=${key}]`));

  await setup.getByRole('button', { name: 'Custom dates' }).click();
  for (const [index, input] of inputs.entries()) {
    await input.fill(customDates[index]);
  }
  await setup.getByRole('button', { name: 'Presets' }).click();
  await expect(setup.locator('.compare-period-preview dd')).toHaveText([/Apr 5.*2024/, /May 2.*2025/]);
  await setup.getByRole('button', { name: 'Custom dates' }).click();
  for (const [index, input] of inputs.entries()) {
    await expect(input).toHaveValue(customDates[index]);
  }

  const response = nextComparison(page);
  await setup.getByRole('button', { name: 'Compare', exact: true }).click();
  const params = new URL((await response).url()).searchParams;
  expect(dateKeys.map(key => params.get(key))).toEqual(customDates);
});
