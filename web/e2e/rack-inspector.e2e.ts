import {expect, test, type Page} from '@playwright/test';
import {clickTop, openApp} from './helpers.ts';
import {guidePath} from '../tests/guide-links.ts';

const saved = (page: Page) => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1'), document.querySelector('#verdictStatus')?.textContent]);

// Sample the close-up's actual rendering, including transparent background.
// The e2e build retains only this canvas's drawing buffer to make it readable.
function image(page: Page){
  return page.locator('#rackInspector canvas').evaluate((el: HTMLCanvasElement) => {
    const c = document.createElement('canvas');
    c.width = 100;
    c.height = 100;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0, c.width, c.height);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let visible = 0, checksum = 0;
    for (let i = 0; i < data.length; i += 4){
      if (data[i + 3] > 0) visible++;
      checksum = (checksum + i * (data[i] + data[i + 1] + data[i + 2])) >>> 0;
    }
    return {visible, checksum};
  });
}

for (const lang of ['en', 'zh']){
  test('inspect real tray counts, rotate and isolate a 3D unit without editing the hall in ' + lang, async ({page}) => {
    const errors = await openApp(page, guidePath('rack-inspector', lang));
    const before = await saved(page);
    const dialog = page.locator('#rackInspector'), canvas = dialog.locator('canvas');
    const count = dialog.locator('#inspectCount'), trigger = page.locator('#inspectRack');
    await clickTop(page, 4, 3);
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(canvas).toHaveAttribute('data-state', 'ready');
    await expect(count).toContainText('18 × 4 = 72 GPU');
    await expect(dialog.locator('#inspectUnit')).toContainText('1 / 18');
    const full = await image(page);
    expect(full.visible).toBeGreaterThan(350);
    await canvas.press('ArrowLeft');
    expect((await image(page)).checksum).not.toBe(full.checksum);
    await dialog.locator('.inspector-tools button').nth(1).click();
    await dialog.locator('#inspectPull').press('Home');
    await expect(dialog.locator('#inspectPull')).toHaveValue('0');
    expect((await image(page)).checksum).not.toBe(full.checksum);
    await dialog.locator('.inspector-step button').last().click();
    await expect(dialog.locator('#inspectUnit')).toContainText('2 / 18');
    await dialog.locator('#inspectIsolate').click();
    await expect(dialog.locator('#inspectPull')).toBeDisabled();
    await expect.poll(async () => (await image(page)).visible).toBeGreaterThan(500);
    await dialog.locator('[data-kind="power"]').click();
    await expect(count).toContainText('8 × 6 = 48 PSU');
    await dialog.locator('[data-kind="nvswitch"]').click();
    await expect(count).toContainText('NVLink');
    await dialog.locator('#inspectIsolate').click();
    await expect(dialog.locator('#inspectPull')).toHaveValue('0');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await saved(page)).toEqual(before);

    // The guide's Helios spans two cells. Open the rack from its right half.
    await clickTop(page, 7, 3);
    await trigger.click();
    await expect(canvas).toHaveAttribute('data-state', 'ready');
    await expect(dialog.locator('#inspectTitle')).toContainText('Helios');
    await expect(count).toContainText('18 × 4 = 72 GPU');
    await expect(dialog.locator('[data-kind="scaleup"] b')).toHaveText('× 6');
    await dialog.locator('#inspectClose').click();
    await clickTop(page, 8, 3);
    await trigger.click();
    await expect(canvas).toHaveAttribute('data-state', 'ready');
    await expect(count).toContainText('2 × 144 = 288');
    expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await dialog.locator('#inspectClose').click();
    await clickTop(page, 10, 3);
    await expect(trigger).toHaveCount(0);
    expect(await saved(page)).toEqual(before);
    expect(errors).toEqual([]);
  });
}

test('catalog counts remain accessible without a second WebGL context', async ({page}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, ...args: Parameters<typeof original>){
      if (args[0] === 'webgl2' && this.closest('#rackInspector')) return null;
      return original.apply(this, args);
    } as typeof original;
  });
  const errors = await openApp(page);
  await page.locator('.chip[data-t="sx6"]').click();
  await page.locator('#inspectRack').click();
  await expect(page.locator('#rackInspector [role="status"]')).toContainText('unavailable');
  await expect(page.locator('#inspectCount')).toContainText('8 × 128 = 1024 logical ports');
  await expect(page.locator('#inspectIsolate')).toBeDisabled();
  await page.locator('.inspector-step button').last().click();
  await expect(page.locator('#inspectUnit')).toContainText('2 / 8');
  await page.locator('#inspectClose').click();
  await expect(page.locator('#rackInspector')).toHaveCount(0);
  expect(errors).toEqual([]);
});
