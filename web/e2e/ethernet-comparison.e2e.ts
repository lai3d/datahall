import {expect, test} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';
import {guidePath} from '../tests/guide-links.ts';

for (const lang of ['en', 'zh']){
  test('Ethernet comparison follows rack types, phase and fabric settings in ' + lang, async ({page}) => {
    const errors = await openApp(page, guidePath('ethernet-comparison', lang));
    await openMode(page, 'design');
    const panel = page.locator('#ethernetComparison'), select = panel.locator('#ethernetRack');
    const row = (key: string) => panel.locator('[data-metric="' + key + '"] td');
    const saved = () => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1'), document.querySelector('#verdictStatus')?.textContent]);
    const before = await saved();
    await expect(select).toHaveCount(0);
    await panel.locator(':scope > summary').press('Enter');
    await expect(panel).toContainText('GB200');
    await expect(select).toHaveValue('gb300');
    await expect(row('radix')).toHaveText(['64', '128', '64']);
    await expect(row('switches')).toHaveText(['22', '12', '22']);
    await select.selectOption('helios');
    await expect(row('radix')).toHaveText(['32', '64', '64']);
    await expect(row('endpoints')).toHaveText(['144', '144', '144']);
    await expect(row('rackUnits')).toHaveText(['25', '22', '22']);
    await panel.locator('.sources summary').click();
    await expect(panel.locator('.sources a')).toHaveCount(4);
    await expect(panel.locator('.sources')).toContainText('N9364E-SG2');
    await expect(panel.locator('.sources')).toContainText('Supermicro');
    await select.selectOption('mi355');
    await expect(row('endpoints')).toHaveText(['64', '64', '64']);
    await expect(panel.locator('.sources')).toContainText('Oracle');
    await select.selectOption('sample-vr200');
    await expect(row('rackUnits')).toHaveText(['22', '24', '24']);
    expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(await saved()).toEqual(before);

    await select.selectOption('gb300');
    await page.locator('#viewPhase button[data-phase="1"]').click();
    await expect(row('switches')).toHaveText(['12', '10', '12']);
    await page.locator('#fabricOversub [data-r="2"]').click();
    await expect(row('uplinks')).toHaveText(['72', '72', '72']);
    await page.locator('#fabricRails').uncheck();
    await expect(row('switches')).toHaveText(['6', '2', '6']);
    await expect(row('uplinks')).toHaveText(['72', '0', '72']);
    expect(errors).toEqual([]);
  });
}

test('an unsupported hall offers an explicit example instead of sizing the wrong racks', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  const panel = page.locator('#ethernetComparison');
  await panel.locator(':scope > summary').click();
  await expect(panel).toContainText('GB200');
  await expect(panel.locator('table')).toHaveCount(0);
  await panel.locator('select').selectOption('sample-gb300');
  await expect(panel.locator('[data-metric="switches"] td')).toHaveText(['12', '10', '12']);
  expect(errors).toEqual([]);
});
