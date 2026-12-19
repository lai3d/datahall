import {expect, test} from '@playwright/test';
import {layout, openApp} from './helpers.ts';

test('Helios uses both cells and keeps the left anchor through selection, undo and reload', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#palette button[data-t="helios"]').press('Enter');
  await page.locator('#stage canvas').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const placed = await layout(page);
  expect(placed.version).toBe(5);
  expect(placed.items).toContain('helios@8,7~2');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#cursorStatus')).toContainText('Helios');
  await page.keyboard.press('Enter');
  await expect(page.locator('#info')).toContainText('column 9, row 8');
  expect(await layout(page)).toEqual(placed);
  await page.locator('#del').click();
  expect((await layout(page)).version).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await layout(page)).toEqual(placed);
  await page.reload();
  await expect(page.locator('#issues li').first()).toBeVisible();
  expect(await layout(page)).toEqual(placed);
  expect(errors).toEqual([]);
});
