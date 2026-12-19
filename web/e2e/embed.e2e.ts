import {expect, test} from '@playwright/test';
import {openApp} from './helpers.ts';

const shared = '#layout=5,5,helios:4.3~2,rpp:3.5,@2:4.3,@f:2_plain_sx';

test('the Share button produces a working article iframe in the current language', async ({page, context}) => {
  const errors = await openApp(page, '/?lang=zh&campaign=private' + shared);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (code: string) => sessionStorage.setItem('code', code),
    }});
  });
  await page.locator('#embedCopy').click();
  await expect(page.locator('#shareMsg')).toContainText('已复制嵌入代码');
  const code = await page.evaluate(() => sessionStorage.getItem('code')!);
  const article = await context.newPage();
  article.on('pageerror', error => errors.push(error.message));
  await article.route('**/article', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: '<!doctype html><article style="width:640px">' + code + '</article>',
  }));
  await article.goto('/article');
  const frame = article.locator('iframe');
  expect(await frame.getAttribute('src')).toBe(new URL('/?embed&lang=zh' + shared, page.url()).href);
  await expect(frame).toHaveAttribute('title', 'GPU 机房三维视图');
  const view = frame.contentFrame();
  await expect(view.locator('#embedCaption')).toContainText('72 颗 GPU');
  await expect(view.locator('#embedCaption')).toContainText('235 kW');
  await expect(view.locator('#panel, #hud, button')).toHaveCount(0);
  await expect(view.locator('canvas')).toBeVisible();
  expect((await frame.boundingBox())!.height).toBeCloseTo(360, 0);
  expect(errors).toEqual([]);
});

test('article view orbits without editing or using local drafts and responds to fragment changes', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('dchall.v1', '{"u":2,"list":[["ib",1,2]]}');
    localStorage.setItem('datahall.lang', 'zh');
    window.vaq = [];
    window.va = (event, props) => window.vaq!.push([event, props]);
  });
  await page.goto('/?embed');
  const caption = page.locator('#embedCaption'), canvas = page.locator('canvas');
  await expect(caption).toContainText('576 GPUs');
  await expect(page.locator('#panel, #stageTools, #hud, #verdict, #hoverTip, button')).toHaveCount(0);
  await expect(page.getByRole('main')).toHaveCount(1);
  expect(new URL(page.url()).hash).toBe('');
  await page.evaluate(hash => { location.hash = hash; }, shared);
  await expect(caption).toContainText('72 GPUs');
  await canvas.focus();
  const before = await canvas.screenshot();
  await canvas.press('ArrowRight');
  await canvas.press('+');
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  for (const key of ['Enter', 'Delete', 'ControlOrMeta+z']) await canvas.press(key);
  await expect(caption).toContainText('72 GPUs');
  expect(new URL(page.url()).hash).toBe(shared);
  await page.evaluate(() => { location.hash = '#layout=99,5'; });
  await expect(caption).toContainText('could not be loaded');
  await page.evaluate(() => { location.hash = '#layout=1,2'; });
  await expect(caption).toContainText('no equipment');
  await page.evaluate(() => { location.hash = ''; });
  await expect(caption).toContainText('576 GPUs');
  expect(await page.evaluate(() => localStorage.getItem('dchall.v1'))).toBe('{"u":2,"list":[["ib",1,2]]}');
  expect(await page.evaluate(() => window.vaq)).toEqual([]);
  expect(errors).toEqual([]);
});

test('blocked clipboard leaves selectable HTML, and a failed WebGL frame keeps the shared URL', async ({page}) => {
  const errors = await openApp(page);
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  await page.locator('#embedCopy').click();
  await expect(page.locator('#embedCode')).toHaveValue(/<iframe .*\?embed&amp;lang=en#layout=1,2,gb200:/);
  await page.addInitScript(() => {
    WebGL2RenderingContext.prototype.clear = () => { throw new Error('Simulated renderer failure'); };
  });
  await page.goto('/?embed' + shared);
  await expect(page.getByRole('alert')).toContainText('WebGL 2');
  await expect(page.locator('canvas, #panel')).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe(shared);
  expect(errors).toEqual([]);
});
