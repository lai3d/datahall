import {expect, test} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';

test('drafts survive tab changes and results reflect edits made while hidden', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  await page.locator('#designsPin').click();
  const drafts = {
    libraryName: 'Plan B', designsLink: 'https://example.org/#layout=3,',
    budgetAmount: '42.5', goalGpus: '1200',
  };
  for (const [id, text] of Object.entries(drafts)) await page.locator('#' + id).fill(text);
  await page.locator('#goalN1').check();
  await openMode(page, 'drill');
  await expect(page.locator('#designs table')).toHaveCount(0);
  await expect(page.locator('#n1')).toContainText('Not N+1 redundant');
  await page.locator('#chainRatings summary').click();
  await page.locator('#chain-B-ups').fill('100');
  await page.locator('#cool-equipment-flow').fill('');
  await openMode(page, 'learn');
  await expect(page.locator('#n1')).toHaveCount(0);
  await page.locator('[data-preset="gb200n1"]').click();
  await openMode(page, 'design');
  for (const [id, text] of Object.entries(drafts)) await expect(page.locator('#' + id)).toHaveValue(text);
  await expect(page.locator('#goalN1')).toBeChecked();
  await expect(page.locator('#designs tr[data-metric="devices"] td')).toHaveText([/./, '16', '20', '+4']);
  await openMode(page, 'drill');
  await expect(page.locator('#n1')).toContainText('N+1 redundant:');
  await expect(page.locator('#chain-B-ups')).toHaveValue('100');
  await expect(page.locator('#cool-equipment-flow')).toHaveValue('');
  await expect(page.locator('#coolingLoops [role="alert"]')).toBeVisible();
  expect(errors).toEqual([]);
});
