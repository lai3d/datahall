import {expect, test} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';

test('an IB rack added later closes a slot shortfall without changing the port verdict', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=3,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5,@3:6.5');
  await openMode(page, 'design');
  const plan = page.locator('#growthFabric');
  const first = plan.locator('li[data-phase="1"]'), last = plan.locator('li[data-phase="3"]');
  await expect(plan.locator('li')).toHaveCount(2);
  await expect(page.locator('#growth tbody tr[data-phase="1"]')).toContainText('OK');
  await expect(first).toContainText('3 needed, 2 placed');
  await expect(first).toContainText('1 slot short');
  await expect(first.locator('.slotGap')).toHaveText('GB300 NVL72 · Plane 1 · Spine 1');
  await expect(last).toHaveAttribute('aria-current', 'step');
  await expect(last).toContainText('All switches fit');
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await expect(first).toHaveAttribute('aria-current', 'step');
  await expect(last).toContainText('3 needed, 3 placed');
  await expect(page.locator('#fabric')).toHaveAttribute('data-ib-needed', '3');
  await page.locator('#fabricRails').uncheck();
  await expect(first).toContainText('1 needed, 2 placed');
  await expect(plan.locator('.slotGap')).toHaveCount(0);
  await page.locator('#undo').click();
  await expect(first).toContainText('1 slot short');
  await page.locator('#viewPhase button[data-phase="all"]').click();
  await openMode(page, 'drill');
  await page.locator('#drillUnit').selectOption('6,5');
  await page.locator('#drillToggle').click();
  await expect(page.locator('#ibUnavailable')).toBeVisible();
  await openMode(page, 'design');
  await expect(last).toContainText('All switches fit');
  await expect(last).toContainText('3 needed, 3 placed');
  expect(errors).toEqual([]);
});

test('a shared Rubin plan groups missing switches by plane and responds to a different ratio', async ({page}) => {
  const racks = Array.from({length: 16}, (_, x) => x + '.3').join('-');
  const ib = Array.from({length: 11}, (_, x) => x + '.5').join('-');
  const errors = await openApp(page, `/?lang=zh#layout=4,5,vr200:${racks},ib:${ib},@2:10.5,@f:2_rail`);
  await openMode(page, 'design');
  const plan = page.locator('#growthFabric'), last = plan.locator('li[data-phase="2"]');
  await expect(last).toContainText('需要 16，已放 11');
  await expect(last).toContainText('缺 10 个槽位');
  await expect(last.locator('.slotGap')).toHaveText('Vera Rubin NVL72 · 网络平面 2 · 叶交换机 7–12，脊交换机 1–4');
  await page.locator('#fabricOversub button[data-r="1"]').click();
  await expect(last).toContainText('需要 25，已放 11');
  await expect(last.locator('.slotGap')).toHaveText([
    'Vera Rubin NVL72 · 网络平面 1 · 脊交换机 7–9',
    'Vera Rubin NVL72 · 网络平面 2 · 叶交换机 1–16，脊交换机 1–9',
  ]);
  expect(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
