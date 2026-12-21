import {expect, test} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';
import {guidePath} from '../tests/guide-links.ts';

for (const lang of ['en', 'zh']){
  test('equipment assumptions check per-device load and keep the hall unchanged in ' + lang, async ({page}) => {
    const errors = await openApp(page, guidePath('equipment-assumptions', lang));
    await openMode(page, 'design');
    const saved = () => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1'), document.querySelector('#verdictStatus')?.textContent]);
    const before = await saved();
    const panel = page.locator('#equipmentTrial'), type = panel.locator('#trialDevice');
    const metric = (key: string) => panel.locator('[data-metric="' + key + '"] td');
    const status = metric('status').last();
    await panel.locator('summary').press('Enter');
    await expect(type).toHaveValue('gb200');
    await expect(metric('it')).toHaveText(['1,028', '1,028']);
    await expect(status).toHaveAttribute('data-blocked', 'false');
    await panel.locator('#trial-kw').fill('150');
    await expect(metric('it')).toHaveText(['1,028', '1,228']);
    await expect(metric('liquid')).toHaveText(['850 / 1,600', '1,020 / 1,600']);
    await expect(status).toContainText('CDU');
    await expect(status).toContainText('892.5 / 800 kW');
    await panel.locator('#trial-cap').fill('3.5');
    await expect(metric('capex')).toHaveText(['$26,720,000', '$30,720,000']);
    await type.selectOption('cdu');
    await panel.locator('#trial-liqCool').fill('892.5');
    await expect(status).toHaveAttribute('data-blocked', 'false');
    await type.selectOption('ib');
    await panel.locator('#trial-ports').fill('287.5');
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(panel.locator('#trialResults')).toHaveCount(0);
    await panel.locator('#trial-ports').fill('287');
    await expect(metric('ports')).toHaveText(['576 / 576', '576 / 574']);
    await expect(status).toHaveAttribute('data-blocked', 'true');
    await panel.locator('#trialEdits [data-field="ports"] button').click();
    await expect(panel.locator('#trial-ports')).toHaveValue('288');
    await expect(status).toHaveAttribute('data-blocked', 'false');
    expect(await saved()).toEqual(before);
    await openMode(page, 'learn');
    await openMode(page, 'design');
    await expect(metric('it')).toHaveText(['1,028', '1,228']);
    expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await panel.locator('#trialEdits > button').click();
    await expect(metric('it')).toHaveText(['1,028', '1,028']);
    await expect(panel.locator('#trialEdits')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('invalid assumptions for a later phase are visible but inactive until the device is present', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=3,2,gb200:3.3,cdu:3.5,rpp:4.5,crah:5.5,ib:6.5,@2:6.5');
  await openMode(page, 'design');
  const panel = page.locator('#equipmentTrial');
  await panel.locator('summary').click();
  await panel.locator('#trialDevice').selectOption('ib');
  await panel.locator('#trial-ports').fill('');
  await expect(panel.getByRole('alert')).toBeVisible();
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await expect(panel.locator('#trialEdits [data-active="false"]')).toContainText('unused');
  await expect(panel.locator('#trialResults')).toBeVisible();
  await page.locator('#viewPhase button[data-phase="all"]').click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await panel.locator('#trialEdits .link').click();
  await expect(panel.locator('#trialResults')).toBeVisible();
  expect(errors).toEqual([]);
});
