import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {layout, openApp} from './helpers.ts';

const link = '/?lang=en#layout=3,5,vr200:3.3,cdu:3.5,@c:3.3_3.5,@2:3.3';
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('dchall.v1'));
const utility = (page: Page, mw: number) => page.locator(`#utility button[data-u="${mw}"]`).click();

test('a new tab can edit and reload a preview, then return to the latest draft', async ({page, context}) => {
  const errors = await openApp(page);
  const original = await saved(page);
  const tab = await context.newPage();
  await tab.goto(link);
  await expect(tab.locator('#sharePreview')).toBeVisible();
  expect(await saved(tab)).toBe(original);
  await utility(tab, 10);
  await tab.locator('#undo').click();
  expect((await layout(tab)).utility).toBe(5);
  await tab.locator('#redo').click();
  await tab.reload();
  await expect(tab.locator('#sharePreview')).toBeVisible();
  expect(await layout(tab)).toMatchObject({utility: 10, extra: ['@c:3.3_3.5', '@2:3.3']});
  expect(await saved(tab)).toBe(original);

  await utility(page, 5);
  const latest = await layout(page);
  await tab.locator('#previewReturn').click();
  await expect(tab.locator('#sharePreview')).toHaveCount(0);
  expect(await layout(tab)).toEqual(latest);
  await expect(tab.locator('#undo')).toBeDisabled();
  await utility(tab, 10);
  expect(JSON.parse((await saved(tab))!).u).toBe(10);
  expect(errors).toEqual([]);
});

test('saving a preview confirms replacement, supports undo, then resumes autosaving', async ({page}) => {
  const errors = await openApp(page, link);
  const original = await saved(page);
  await utility(page, 10);
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#previewSave').click();
  await expect(page.locator('#sharePreview')).toBeVisible();
  expect(await saved(page)).toBe(original);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#previewSave').click();
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  const adopted = await saved(page);
  expect(JSON.parse(adopted!)).toEqual({u: 10, list: [
    ['vr200', 3, 3, {feeds: {coolantSource: [3, 5]}, phase: 2}], ['cdu', 3, 5],
  ]});
  await page.locator('#undo').click();
  expect(await saved(page)).toBe(original);
  await page.locator('#redo').click();
  expect(await saved(page)).toBe(adopted);
  await page.reload();
  await page.waitForFunction(() => !!window.__datahall);
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  await utility(page, 2);
  expect(JSON.parse((await saved(page))!).u).toBe(2);
  expect(errors).toEqual([]);
});

test('pasting a hash and clearing the preview cannot erase the draft', async ({page}) => {
  const errors = await openApp(page);
  const original = await saved(page);
  await page.evaluate(hash => { location.hash = hash; }, link.split('#')[1]);
  await expect(page.locator('#sharePreview')).toBeVisible();
  await page.locator('button[data-preset="empty"]').click();
  await page.reload();
  await expect(page.locator('#sharePreview')).toBeVisible();
  expect((await layout(page)).items).toEqual([]);
  expect(await saved(page)).toBe(original);
  await page.locator('#previewReturn').click();
  expect((await layout(page)).items).toHaveLength(16);
  expect(errors).toEqual([]);
});

test('a first-time visitor can retry a failed save from the Chinese preview @mobile', async ({page}) => {
  const errors = await openApp(page, link.replace('lang=en', 'lang=zh'), {fresh: true});
  await expect(page.locator('#previewReturn')).toHaveText('退出预览');
  expect(await saved(page)).toBeNull();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value){
      if (key !== 'dchall.v1') return write.call(this, key, value);
      Storage.prototype.setItem = write;
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await page.locator('#previewSave').tap();
  await expect(page.locator('#sharePreview [role="alert"]')).toBeVisible();
  expect(await saved(page)).toBeNull();
  await page.locator('#previewSave').tap();
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  expect(JSON.parse((await saved(page))!).list).toHaveLength(2);
  expect(errors).toEqual([]);
});
