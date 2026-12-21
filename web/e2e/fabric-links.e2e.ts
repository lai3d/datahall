import {expect, test, type Page} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';

// Count pixels in the unlit cable material on the real WebGL canvas. Reading
// immediately after renderOnce also works without preserveDrawingBuffer.
function cablePixels(page: Page, variable = '--net'){
  return page.evaluate(variable => {
    const canvas = document.querySelector<HTMLCanvasElement>('#stage canvas')!;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d')!;
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    window.__datahall!.renderOnce();
    ctx.drawImage(canvas, 0, 0);
    const {data} = ctx.getImageData(0, 0, copy.width, copy.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4){
      if (Math.abs(data[i] - r) <= 2 && Math.abs(data[i + 1] - g) <= 2 && Math.abs(data[i + 2] - b) <= 2) n++;
    }
    return n;
  }, variable);
}

test('leaf–spine bundles appear in Design, follow Drill and clear in Learn', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5');
  const count = page.locator('#fabric3dCount');
  const toggle = page.locator('#fabric3d');
  await openMode(page, 'design');
  await expect(count).toHaveText('4 bundles · 72 live links');
  const visible = await cablePixels(page);
  await toggle.uncheck();
  const hidden = await cablePixels(page);
  expect(visible).toBeGreaterThan(hidden + 20);
  await openMode(page, 'drill');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(count).toHaveText('1 bundle · 18 live links');
  const amber = await cablePixels(page, '--warn');
  await page.locator('#ibFault').selectOption('2');
  await page.locator('#ibToggle').click();
  await expect(count).toHaveText('1 bundle · 17 live links');
  expect(await cablePixels(page, '--warn')).toBeGreaterThan(amber + 20);
  await page.locator('#ibSwitch').selectOption('4');
  await expect(count).toHaveText('4 bundles · 72 live links');
  await page.locator('#ibToggle').click();
  await expect(count).toHaveText('0 bundles · 0 live links');
  await page.locator('#drillUnit').selectOption('6,5');
  await page.locator('#drillToggle').click();
  await page.locator('#ibAssume').check();
  await expect(count).toHaveText('0 bundles · 0 live links');
  await page.locator('#drillRestoreAll').click();
  await expect(count).toHaveText('1 bundle · 18 live links');
  await openMode(page, 'learn');
  await expect(toggle).toHaveCount(0);
  expect(await cablePixels(page)).toBeLessThan(visible - 20);
  expect(errors).toEqual([]);
});

test('only installed slots on the selected Rubin plane and phase are drawn', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=3,2,vr200:2.2,ib:1.5-2.5-3.5,@2:2.2');
  await openMode(page, 'design');
  await expect(page.locator('#fabric3dCount')).toContainText('72 live links');
  const visible = await cablePixels(page);
  await page.locator('#fabric3dPlane').selectOption('1');
  await expect(page.locator('#fabric3dCount')).toHaveText('0 bundles · 0 live links');
  expect(await cablePixels(page)).toBeLessThan(visible - 20);
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await expect(page.locator('#fabric3d')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('dense plans let the user trace each leaf separately', async ({page}) => {
  const rows = (z: number) => Array.from({length: 16}, (_, i) => (i % 8) + '.' + (z + Math.floor(i / 8))).join('-');
  const errors = await openApp(page, '/?lang=en#layout=1,5,gb300:' + rows(2) + ',ib:' + rows(5));
  await openMode(page, 'design');
  await expect(page.locator('#fabric3dLeaf option')).toHaveCount(16);
  await page.locator('#fabric3dLeaf').selectOption('15');
  await expect(page.locator('#fabric3dCount')).toContainText('72 live links');
  await page.locator('#fabricOversub button[data-r="2"]').click();
  await expect(page.locator('#fabric3dLeaf')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const lang of ['en', 'zh']){
  test('traffic trace locates both slots and clears the overloaded WebGL material in ' + lang, async ({page}) => {
    const sx = lang === 'zh';
    const layout = sx ? '4,2,gb300:3.3,sx:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5,@f:1_rail_sx'
      : '1,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5';
    const errors = await openApp(page, '/?lang=' + lang + '#layout=' + layout);
    await openMode(page, 'drill');
    const saved = () => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1')]);
    const before = await saved();
    const toggle = page.locator('#trafficFollow'), trace = page.locator('#trafficTrace');
    const summary = page.locator('#fabricTraffic summary');
    await summary.press('Enter');
    await page.locator('#ibFault').selectOption('2');
    await page.locator('#ibToggle').click();
    const normalRed = await cablePixels(page, '--bad');
    await toggle.check();
    await expect(trace).toContainText(sx ? 'R06_C05 / 槽位 1 → R06_C06 / 槽位 1' : 'R06_C05 / slot 1 → R06_C07 / slot 1');
    await expect(trace).toContainText('105.88%');
    await expect(trace).toHaveAttribute('data-over', 'true');
    const red = await cablePixels(page, '--bad');
    expect(red).toBeGreaterThan(normalRed + 20);
    const amber = await cablePixels(page, '--warn');
    await page.locator('#trafficReduce').click();
    await expect(trace).toHaveAttribute('data-over', 'false');
    await expect(trace).toContainText('99.53%');
    expect(await cablePixels(page, '--bad')).toBeLessThan(red - 20);
    expect(await cablePixels(page, '--warn')).toBeGreaterThan(amber + 20);
    await page.locator('#trafficDemand').press('Home');
    await expect(trace).toHaveCount(0);
    await page.locator('#trafficDemand').press('End');
    await expect(trace).toBeVisible();
    await page.locator('#fabric3d').uncheck();
    await expect(trace).toHaveCount(0);
    expect(await cablePixels(page, '--bad')).toBeLessThan(red - 20);
    await page.locator('#fabric3d').check();
    await expect(trace).toHaveAttribute('data-over', 'true');
    await summary.click();
    await expect(trace).toHaveCount(0);
    expect(await cablePixels(page, '--bad')).toBeLessThan(red - 20);
    await summary.press('Enter');
    await page.locator('#ibSwitch').selectOption('4');
    await page.locator('#ibToggle').click();
    await expect(page.locator('#trafficStatus')).toHaveAttribute('data-state', 'disconnected');
    await expect(toggle).toHaveCount(0);
    await expect(trace).toHaveCount(0);
    expect(await saved()).toEqual(before);
    expect(errors).toEqual([]);
  });
}

test('an assumed fabric without enough installed switch slots cannot draw a traffic trace', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,2,gb300:3.3,ib:4.5');
  await openMode(page, 'drill');
  await page.locator('#ibAssume').check();
  await page.locator('#fabricTraffic summary').press('Enter');
  await expect(page.locator('#trafficPath')).toContainText('installed, online');
  await expect(page.locator('#trafficFollow')).toHaveCount(0);
  await expect(page.locator('#fabric3dCount')).toHaveText('0 bundles · 0 live links');
  expect(errors).toEqual([]);
});
