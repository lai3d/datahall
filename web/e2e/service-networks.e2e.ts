import {expect, test} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';
import {guidePath} from '../tests/guide-links.ts';

for (const lang of ['en', 'zh']){
  test(`front-end and storage exercises isolate traffic edits and follow phase changes in ${lang}`, async ({page}) => {
    const errors = await openApp(page, guidePath('service-networks', lang));
    await openMode(page, 'drill');
    const saved = () => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1')]);
    const before = await saved();
    const panel = page.locator('#serviceNetworks');
    const front = panel.locator('[data-service="front"]'), store = panel.locator('[data-service="storage"]');
    const frontStatus = front.getByRole('status'), storageStatus = store.getByRole('status');
    const power = await page.locator('#verdictStatus').innerText();
    await panel.locator(':scope > summary').press('Enter');
    await expect(frontStatus).toHaveAttribute('data-state', 'risk');
    await expect(front.locator('[data-case="loseService"] td')).toHaveText(['100 Gb/s', '100 Gb/s']);
    await expect(store.locator('[data-case="loseAccess"] td')).toHaveText(['700 Gb/s', '100 Gb/s']);
    await expect(store.locator('[data-case="loseService"] td')).toHaveText(['400 Gb/s', '400 Gb/s']);
    await store.locator('.service-plan button').click();
    await expect(storageStatus).toHaveAttribute('data-state', 'pass');
    await expect(frontStatus).toHaveAttribute('data-state', 'risk');
    await store.locator('summary').click();
    await expect(page.locator('#service-storage-accessLinks')).toHaveValue('2');
    await expect(page.locator('#service-storage-serviceLinks')).toHaveValue('3');
    await front.locator('summary').click();
    const demand = page.locator('#service-front-demand');
    await demand.fill('');
    await expect(front.getByRole('alert')).toBeVisible();
    await expect(front.locator('table')).toHaveCount(0);
    await expect(panel).not.toContainText('NaN');
    await demand.fill('40');
    await expect(frontStatus).toHaveAttribute('data-state', 'short');
    await expect(front.locator('[data-case="normal"] td')).toHaveText(['200 Gb/s', '120 Gb/s']);
    await front.locator('.service-plan button').click();
    await expect(frontStatus).toHaveAttribute('data-state', 'pass');
    await expect(page.locator('#verdictStatus')).toHaveText(power);
    expect(await saved()).toEqual(before);

    await openMode(page, 'design');
    await page.locator('#viewPhase button[data-phase="1"]').click();
    await openMode(page, 'drill');
    await expect(storageStatus).toHaveAttribute('data-state', 'missing');
    await expect(store.locator('table')).toHaveCount(0);
    await expect(demand).toBeVisible();
    await expect(demand).toHaveValue('40');
    await expect(frontStatus).toHaveAttribute('data-state', 'pass');
    await openMode(page, 'design');
    await page.locator('#viewPhase button[data-phase="all"]').click();
    await openMode(page, 'drill');
    await expect(storageStatus).toHaveAttribute('data-state', 'pass');
    await front.locator('.service-fields button').click();
    await expect(demand).toHaveValue('25');
    await expect(frontStatus).toHaveAttribute('data-state', 'risk');
    await expect(storageStatus).toHaveAttribute('data-state', 'pass');
    expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}
