import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {layout} from './helpers.ts';

const draft = JSON.stringify({u: 5, list: [['vr200', 2, 3], ['rpp', 2, 4]]});
const shared = '#layout=1,2,gb200:3.3';
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('dchall.v1'));

// Seed once. A reload must recover what was actually left in storage.
async function prepare(page: Page){
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(value => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('dchall.v1', value);
  }, draft);
  return errors;
}

test('a slow scene keeps editing disabled while language, theme and help work', async ({page}) => {
  const errors = await prepare(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/scene-*.js', async route => {
    await gate;
    await route.continue();
  });
  await page.goto('/?lang=en' + shared, {waitUntil: 'domcontentloaded'});
  const device = page.locator('#palette button[data-t="gb200"]');
  const preset = page.locator('button[data-preset="rubin"]');
  try {
    await expect(page.locator('#sceneStatus [role="status"]')).toContainText('Loading');
    await expect(page.locator('#issues')).toHaveCount(0);
    for (const button of [device, preset, page.locator('#utility button[data-u="10"]')]){
      await expect(button).toBeDisabled();
      await button.click({force: true});
    }
    await page.locator('#lang button[data-lang="zh"]').click();
    await expect(page.locator('#sceneStatus')).toContainText('正在加载');
    await page.locator('#theme').click();
    await page.locator('#methodOpen').click();
    await expect(page.locator('#method')).toBeVisible();
    await page.locator('#methodClose').click();
    expect(new URL(page.url()).hash).toBe(shared);
    expect(await saved(page)).toBe(draft);
  } finally {
    release();
  }
  await expect(page.locator('#sharePreview')).toBeVisible();
  await expect(page.locator('#sceneStatus')).toHaveCount(0);
  await expect(device).toBeEnabled();
  await expect(device).toHaveAttribute('aria-pressed', 'false');
  expect((await layout(page)).items).toEqual(['gb200@3,3']);
  await preset.click();
  expect((await layout(page)).items).toContain('vr200@3,3');
  expect(await saved(page)).toBe(draft);
  expect(errors).toEqual([]);
});

test('failed controls download offers a retry that preserves the share link and draft @mobile', async ({page}) => {
  const errors = await prepare(page);
  const controls = '**/assets/controls-*.js';
  await page.route(controls, route => route.abort());
  await page.goto('/?lang=zh' + shared);
  await expect(page.locator('#sceneStatus [role="alert"]')).toContainText('加载失败');
  await expect(page.locator('#sceneRetry')).toBeInViewport();
  await expect(page.locator('#stage canvas')).toHaveCount(0);
  await expect(page.locator('button[data-preset="empty"]')).toBeDisabled();
  expect(await saved(page)).toBe(draft);
  await page.unroute(controls);
  await page.locator('#sceneRetry').tap();
  await expect(page.locator('#sharePreview')).toBeVisible();
  await expect(page.locator('#stage canvas')).toHaveCount(1);
  expect(new URL(page.url()).hash).toBe(shared);
  await page.locator('#previewReturn').tap();
  expect((await layout(page)).items).toEqual(['rpp@2,4', 'vr200@2,3']);
  expect(errors).toEqual([]);
});

test('a failed first WebGL frame leaves the original draft and URL intact until retry', async ({page}) => {
  const errors = await prepare(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('failedOnce')) return;
    WebGL2RenderingContext.prototype.clear = () => {
      sessionStorage.setItem('failedOnce', '1');
      throw new Error('Simulated renderer failure');
    };
  });
  await page.goto('/?lang=en');
  await expect(page.locator('#sceneStatus [role="alert"]')).toContainText('WebGL 2');
  await expect(page.locator('#stage canvas')).toHaveCount(0);
  await page.locator('#theme').click();
  expect(await saved(page)).toBe(draft);
  expect(new URL(page.url()).hash).toBe('');
  await page.locator('#sceneRetry').click();
  await expect(page.locator('#stage canvas')).toHaveCount(1);
  await expect(page.locator('#palette button[data-t="gb200"]')).toBeEnabled();
  expect(await layout(page)).toMatchObject({utility: 5, items: ['rpp@2,4', 'vr200@2,3']});
  await expect(page.locator('#sharePreview')).toHaveCount(0);
  expect(errors).toEqual([]);
});
