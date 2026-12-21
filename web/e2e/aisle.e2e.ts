import {expect, test, type Page} from '@playwright/test';
import {guidePath} from '../tests/guide-links.ts';
import {clickTop, openApp, openMode} from './helpers.ts';

const saved = (page: Page) => page.evaluate(() => [
  location.href, localStorage.getItem('dchall.v1'), document.querySelector('#verdictStatus')?.textContent,
  document.querySelector('#info')?.textContent, document.querySelector('#drillStatus')?.textContent,
]);

// The editor and the walk must use one canvas. Sample it immediately after a
// forced frame because the normal WebGL drawing buffer is not persistent.
const pixels = (page: Page) => page.evaluate(() => {
  const src = document.querySelector<HTMLCanvasElement>('#stage canvas')!;
  const dst = document.createElement('canvas');
  dst.width = 96; dst.height = 64;
  const ctx = dst.getContext('2d')!;
  window.__datahall!.renderOnce();
  ctx.drawImage(src, 0, 0, dst.width, dst.height);
  return dst.toDataURL();
});

for (const lang of ['en', 'zh']){
  test('walking an aisle follows real supplies and restores the camera and selection in ' + lang, async ({page}) => {
    const errors = await openApp(page, guidePath('aisle-inspection', lang));
    await openMode(page, 'drill');
    await clickTop(page, 4, 3);
    const before = await saved(page);
    const orbit = await pixels(page);
    const enter = page.locator('#aisleOpen'), dialog = page.locator('#aisle');
    await enter.click();
    const view = page.locator('#aisleView'), reading = page.locator('#aisleReading');
    const arrow = page.locator('#aisleMap g');
    await expect(view).toBeFocused();
    await expect(reading).toContainText('R04_C05');
    await expect(reading).toContainText('125 kW');
    await expect(reading).not.toContainText('kW kW');
    await expect(reading.locator('button')).toHaveText(['R06_C05', 'R06_C09']);
    await expect(page.locator('#stage canvas')).toHaveCount(1);
    await expect(page.locator('#stageTools')).toBeHidden();
    const initial = await arrow.getAttribute('transform');
    const aisle = await pixels(page);
    expect(aisle).not.toEqual(orbit);
    await view.press('ArrowRight');
    await expect(arrow).not.toHaveAttribute('transform', initial!);
    expect(await pixels(page)).not.toEqual(aisle);
    const turned = await arrow.getAttribute('transform');
    await view.press('w');
    await expect(arrow).not.toHaveAttribute('transform', turned!);
    await page.locator('#aisleHome').click();
    await expect(arrow).toHaveAttribute('transform', initial!);
    await reading.getByRole('button', {name: 'R06_C05'}).click();
    await expect(reading).toContainText('106.25 / 800 kW');
    await page.locator('#aisleJump').selectOption('8,5');
    await expect(reading).toContainText('R06_C09');
    await view.press('f');
    await view.press('Delete');
    await view.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(enter).toBeFocused();
    await expect.poll(() => pixels(page)).toBe(orbit);
    expect(await saved(page)).toEqual(before);
    expect(errors).toEqual([]);
  });
}

test('walking the powered failure drill distinguishes the offline CDU and its overloaded neighbor', async ({page}) => {
  // Inspect the steady state with the animated supply dots turned off.
  await page.emulateMedia({reducedMotion: 'reduce'});
  const errors = await openApp(page, guidePath('aisle-inspection', 'zh'));
  await openMode(page, 'drill');
  await page.locator('#stagePower').click();
  await page.locator('#drillUnit').selectOption('4,5');
  await page.locator('#drillToggle').click();
  const before = await saved(page);
  await page.locator('#aisleOpen').click();
  const reading = page.locator('#aisleReading'), jump = page.locator('#aisleJump');
  await expect(reading).toContainText('R06_C06');
  await expect(reading).toContainText('850 / 800 kW');
  await expect(reading).toContainText('超载 50 kW');
  await jump.selectOption('4,5');
  await expect(reading).toContainText('故障');
  await expect(reading).not.toContainText('kW');
  await jump.selectOption('4,3');
  await expect(reading.locator('button')).toHaveText(['R06_C06', 'R06_C09']);
  await page.locator('#aisleClose').click();
  await expect(page.locator('#aisle')).toHaveCount(0);
  await expect(page.locator('#stagePower')).toHaveClass(/on/);
  expect(await saved(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('the aisle reserves later equipment, and navigating to another hall exits the visit', async ({page}) => {
  const errors = await openApp(page, guidePath('service-networks', 'en'));
  await openMode(page, 'design');
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await openMode(page, 'drill');
  await page.locator('#aisleOpen').click();
  await page.locator('#aisleJump').selectOption('2,5');
  await expect(page.locator('#aisleReading')).toContainText('Outside the viewed phase');
  await page.evaluate(() => { location.hash = '#layout=5,2,helios:6.3~2'; });
  await expect(page.locator('#aisle')).toHaveCount(0);
  await page.locator('#aisleOpen').click();
  await expect(page.locator('#aisleReading')).toContainText('R04_C07');
  await expect(page.locator('#aisleReading')).toContainText('Helios');
  await expect(page.locator('#aisleReading')).toContainText('No supply');
  await page.locator('#aisleClose').click();
  expect(errors).toEqual([]);
});

test('Esc followed immediately by Enter reopens each inspection from its own button', async ({page}) => {
  const errors = await openApp(page, guidePath('aisle-inspection', 'en'));
  await openMode(page, 'drill');
  await clickTop(page, 4, 3);
  for (const [trigger, inside] of [['#aisleOpen', '#aisleView'], ['#inspectRack', '#inspectClose']]){
    await page.locator(trigger).click();
    await expect(page.locator(inside)).toBeFocused();
    await page.keyboard.press('Escape');
    // Do not wait for the native dialog close event between these keystrokes.
    await page.keyboard.press('Enter');
    await expect(page.locator(inside)).toBeFocused();
    if (inside === '#inspectClose') await expect(page.locator('#rackInspector canvas')).toHaveAttribute('data-state', 'ready');
    await page.keyboard.press('Escape');
    await expect(page.locator(trigger)).toBeFocused();
  }
  expect(errors).toEqual([]);
});
