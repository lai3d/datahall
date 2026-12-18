import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {layout, openApp, openMode} from './helpers.ts';

const draft = (page: Page) => page.evaluate(() => localStorage.getItem('dchall.v1'));
const pin = (page: Page) => page.evaluate(() => localStorage.getItem('datahall.pinned'));
async function save(page: Page, name: string){
  await page.locator('#libraryName').fill(name);
  await page.locator('#librarySave').click();
  await expect(page.locator('#libraryList option:checked')).toHaveText(name);
}

test('a previous version can be restored, undone or copied without losing the latest version', async ({page}) => {
  const errors = await openApp(page);
  const original = await layout(page);
  await openMode(page, 'design');
  await save(page, 'East');
  await page.locator('#utility button[data-u="5"]').click();
  await page.locator('#libraryAppend').click();
  await expect(page.locator('#libraryHistory option')).toHaveCount(2);
  await page.reload();
  await page.locator('#libraryHistory').selectOption('0');
  await expect(page.locator('#libraryOpen')).toHaveText('Restore to editor');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#libraryOpen').click();
  expect(await layout(page)).toEqual(original);
  await page.locator('#undo').click();
  expect((await layout(page)).utility).toBe(5);
  await page.locator('#libraryCopy').click();
  await expect(page.locator('#libraryName')).toHaveValue('East (2)');
  await page.locator('#librarySave').click();
  await expect(page.locator('#libraryHistory option')).toHaveCount(1);
  await expect(page.locator('#library .library-pick')).toContainText('2 MW');
  await page.locator('#libraryRename').click();
  await save(page, 'West');
  await page.locator('#libraryList').selectOption({label: 'East'});
  await expect(page.locator('#libraryHistory option')).toHaveCount(2);
  await expect(page.locator('#library .library-pick')).toContainText('5 MW');
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#libraryDelete').click();
  await expect(page.locator('#libraryList option')).toHaveCount(2);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#libraryDelete').click();
  await expect(page.locator('#libraryList option')).toHaveText('West');
  expect((await layout(page)).utility).toBe(5);
  expect(errors).toEqual([]);
});

test('comparing two saved designs leaves the separate draft, pin and URL unchanged', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  await save(page, 'GB200');
  await page.locator('#designsPin').click();
  await openMode(page, 'learn');
  await page.locator('button[data-preset="rubin"]').click();
  await openMode(page, 'design');
  await save(page, 'Rubin');
  await page.locator('#utility button[data-u="10"]').click();
  const before = [page.url(), await draft(page), await pin(page)];
  await page.locator('#libraryList').selectOption({label: 'GB200'});
  await page.locator('#libraryCompare').selectOption({label: 'Rubin'});
  const table = page.locator('#libraryResults');
  await expect(table.locator('tr[data-metric="gpus"] td')).toHaveText(['GPU', '576', '720', '+144']);
  await openMode(page, 'learn');
  await expect(table).toHaveCount(0);
  await openMode(page, 'design');
  await expect(table.locator('tr[data-metric="utilityMw"]')).toContainText('5 MW');
  await expect(table.locator('tr[data-metric="utilityMw"]')).not.toContainText('10 MW');
  expect([page.url(), await draft(page), await pin(page)]).toEqual(before);
  expect(errors).toEqual([]);
});

test('a saved preview keeps its phases and feeds across tabs and protects the draft', async ({page, context}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  const before = await draft(page);
  const tab = await context.newPage();
  await tab.goto('/?lang=en#layout=3,5,vr200:3.3,cdu:3.5,@c:3.3_3.5,@2:3.3');
  await expect(tab.locator('#sharePreview')).toBeVisible();
  const link = tab.url();
  await save(tab, 'Shared rack');
  expect(tab.url()).toBe(link);
  await expect(page.locator('#libraryList option')).toHaveText('Shared rack');
  // An unrelated save in the preview tab must not silently redirect the next version in the first tab.
  await save(tab, 'Another design');
  await expect(page.locator('#libraryList option')).toHaveCount(2);
  await expect(page.locator('#libraryList option:checked')).toHaveText('Shared rack');
  await tab.locator('#utility button[data-u="10"]').click();
  await tab.locator('#libraryOpen').click();
  expect(await layout(tab)).toMatchObject({utility: 5, extra: ['@c:3.3_3.5', '@2:3.3']});
  await expect(tab.locator('#sharePreview')).toBeVisible();
  expect(await draft(page)).toBe(before);
  await tab.locator('#previewReturn').click();
  expect((await layout(tab)).items).toHaveLength(16);
  expect(errors).toEqual([]);
});

test('a failed save keeps the name and the Chinese library fits the panel @mobile', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh');
  await openMode(page, 'design');
  const before = await draft(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value){
      if (!key.startsWith('datahall.library.')) return set.call(this, key, value);
      Storage.prototype.setItem = set;
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  const name = '测试机房'.repeat(12);
  await page.locator('#libraryName').fill(name);
  await page.locator('#librarySave').tap();
  await expect(page.locator('#library [role="alert"]')).toContainText('无法更新方案库');
  await expect(page.locator('#libraryName')).toHaveValue(name);
  await expect(page.locator('#libraryList')).toHaveCount(0);
  await page.locator('#librarySave').tap();
  await save(page, '备用方案');
  await page.locator('#libraryCompare').selectOption({label: name});
  await expect(page.locator('#libraryResults')).toBeVisible();
  expect(await page.locator('#library').evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await draft(page)).toBe(before);
  expect(errors).toEqual([]);
});
