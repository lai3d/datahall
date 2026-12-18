import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {openApp} from './helpers.ts';

// The e2e build never injects the Vercel script. Capture only what the SDK
// would queue on this document, including any unexpected fields or events.
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    window.vaq = [];
    window.va = (event, props) => window.vaq!.push([event, props]);
  });
});

async function views(page: Page, ...paths: string[]){
  await expect(page.locator('script[src*="/_vercel/insights/"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.vaq)).toEqual(paths.map(path => ['pageview', {path}]));
}

test('only a fresh preview counts as a share, including a legacy link and hash navigation after reload', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&budget=50000000#layout=1,5,vr200:3.3');
  await expect(page.locator('#sharePreview')).toBeVisible();
  await views(page, '/shared');
  await page.locator('#utility button[data-u="10"]').click();
  await views(page, '/shared');
  await page.reload();
  await expect(page.locator('#sharePreview')).toBeVisible();
  await views(page, '/reload');
  await page.evaluate(() => { location.hash = 'layout=2,2,gb300:1.1,rpp:1.2,@p:1.1_1.2'; });
  await expect(page.locator('#shareMsg')).toContainText('Loaded 2 devices');
  await views(page, '/reload', '/shared');
  await page.goBack();
  await expect(page.locator('#shareMsg')).toContainText('Loaded 1 device');
  await page.goForward();
  await expect(page.locator('#shareMsg')).toContainText('Loaded 2 devices');
  await page.locator('#previewReturn').click();
  await views(page, '/reload', '/shared');
  expect(errors).toEqual([]);
});

test('autosaves, invalid links and empty previews do not create share opens', async ({page}) => {
  const errors = await openApp(page);
  await views(page, '/');
  await page.locator('#utility button[data-u="5"]').click();
  await page.reload();
  await page.waitForFunction(() => !!window.__datahall);
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  await views(page, '/reload');
  await page.evaluate(() => { location.hash = 'layout=99,5,unknown:1.2'; });
  await expect(page.locator('#shareMsg')).toContainText('Share link not loaded');
  await page.evaluate(() => { location.hash = 'layout=1,5'; });
  await expect(page.locator('#sharePreview')).toBeVisible();
  await views(page, '/reload');
  expect(errors).toEqual([]);
});

test('share actions count only clipboard successes and keep the current layout out of analytics', async ({page}) => {
  const errors = await openApp(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async () => { throw new DOMException('Blocked', 'NotAllowedError'); },
    }});
  });
  await page.locator('#shareCopy').click();
  await expect(page.locator('#shareMsg')).toContainText('browser blocked copying');
  await views(page, '/');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (url: string) => { sessionStorage.setItem('copied', url); },
    }});
  });
  await page.locator('#shareCopy').click();
  await expect(page.locator('#shareMsg')).toContainText('Link copied');
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(page.url());
  await views(page, '/', '/share-copy');
  await page.locator('button[data-preset="empty"]').click();
  await page.locator('#shareCopy').click();
  await expect(page.locator('#shareMsg')).toContainText('hall is empty');
  await views(page, '/', '/share-copy');
  await page.locator('#scenarios button[data-scenario="powerOn"]').click();
  await page.locator('#repairApply').click();
  await page.locator('#power').click();
  await page.locator('#scenarioShare').click();
  await expect(page.locator('#shareMsg')).toContainText('Link copied');
  await views(page, '/', '/share-copy', '/scenario-powerOn-done', '/share-copy');
  expect(errors).toEqual([]);
});
