import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {layout, openApp, openMode} from './helpers.ts';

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

const ratio = (page: Page, n: number) => page.locator(`#fabricOversub button[data-r="${n}"]`);

test('copying a powered hall shares its plan and network edits leave power and the draft alone', async ({page, context}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5');
  const original = await saved(page);
  await openMode(page, 'design');
  await page.locator('#stagePower').click();
  await ratio(page, 2).click();
  await expect(page.locator('#fabric3dCount')).toHaveText('4 bundles · 36 live links');
  await page.locator('#undo').click();
  expect((await layout(page)).version).toBe(1);
  await expect(page.locator('#fabric3dCount')).toHaveText('4 bundles · 72 live links');
  await page.locator('#redo').click();
  await expect(page.locator('#verdictStatus')).toHaveText('Powered on');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (url: string) => { sessionStorage.setItem('networkLink', url); },
    }});
  });
  await page.locator('#shareCopy').click();
  await expect(page.locator('#shareMsg')).toContainText('Link copied');
  const url = await page.evaluate(() => sessionStorage.getItem('networkLink'));
  expect(url).toBe(page.url());
  expect(url).toMatch(/,@f:2_rail$/);
  const recipient = await context.newPage();
  await recipient.goto(url!);
  await expect(recipient.locator('#sharePreview')).toBeVisible();
  await expect(ratio(recipient, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(recipient.locator('#fabric3dCount')).toHaveText('4 bundles · 36 live links');
  await recipient.locator('#fabricRails').uncheck();
  await recipient.reload();
  await expect(recipient.locator('#fabricRails')).not.toBeChecked();
  await expect(recipient.locator('#fabric')).toHaveAttribute('data-switches', '1');
  expect(await saved(recipient)).toBe(original);
  expect(errors).toEqual([]);
});

test('a v3 link resets the plan in preview and changing only network options is an undoable replacement', async ({page}) => {
  const errors = await openApp(page, link.replace('layout=3', 'layout=4') + ',@f:3_plain');
  await openMode(page, 'design');
  page.once('dialog', d => d.accept());
  await page.locator('#previewSave').click();
  const draft = await saved(page);
  expect(JSON.parse(draft!).fabric).toEqual({oversubscription: 3, railOptimized: false});
  await page.reload();
  await expect(ratio(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  const openLegacy = async () => {
    await page.evaluate(hash => { location.hash = hash; }, link.split('#')[1]);
    await expect(page.locator('#sharePreview')).toBeVisible();
    await expect(page.locator('#fabricRails')).toBeChecked();
    await expect(ratio(page, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(await saved(page)).toBe(draft);
  };
  await openLegacy();
  await page.locator('#previewReturn').click();
  await expect(page.locator('#fabricRails')).not.toBeChecked();
  expect((await layout(page)).extra).toEqual(['@c:3.3_3.5', '@2:3.3', '@f:3_plain']);
  await openLegacy();
  page.once('dialog', d => d.accept());
  await page.locator('#previewSave').click();
  expect(JSON.parse((await saved(page))!).fabric).toBeUndefined();
  await page.locator('#undo').click();
  expect(await saved(page)).toBe(draft);
  await page.locator('#redo').click();
  expect((await layout(page)).version).toBe(3);
  expect(errors).toEqual([]);
});

test('a malformed plan warns without losing devices and pasted comparison links retain their options', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=4,2,gb300:3.3,@f:3_plain,@f:1_rail');
  await expect(page.locator('#shareWarnings')).toContainText('duplicate or invalid network settings');
  expect(await layout(page)).toMatchObject({version: 1, items: ['gb300@3,3']});
  await openMode(page, 'design');
  await page.locator('#designsLink').fill('https://example.org/#layout=4,2,gb300:3.3,@f:2_plain');
  await page.locator('#designsLinkGo').click();
  await expect(page.locator('#designsSwap')).toBeVisible();
  await page.reload();
  await expect(page.locator('#designs [data-metric="fabric"] td')).toHaveText([
    'Back-end fabric', '2:1 · plain leaf and spine', '1:1 · rail-optimized', '',
  ]);
  await page.locator('#designsSwap').click();
  await expect(ratio(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#fabricRails')).not.toBeChecked();
  expect((await layout(page)).extra).toEqual(['@f:2_plain']);
  await page.locator('#undo').click();
  expect((await layout(page)).version).toBe(1);
  expect(errors).toEqual([]);
});
