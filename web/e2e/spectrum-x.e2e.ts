// Spectrum-X Ethernet back-end and the lab export, through the real panel
import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {AIR_DIR, AIR_SAMPLES} from '../scripts/air-samples.ts';
import {openApp, openMode} from './helpers.ts';

const HALL = '#layout=1,2,gb300:0.3-1.3,sx:0.5-1.5-2.5,ib:4.5,gb200:6.3,cdu:8.5,rpp:9.5';

test('Spectrum-X: the reference plan for two GB300 racks, its own switch racks and a lab export', async ({page}) => {
  const errors = await openApp(page, `/?lang=en${HALL}`);
  await openMode(page, 'design');
  const fabric = page.locator('#fabric');
  await expect(fabric).toHaveAttribute('data-network', 'x800');
  await expect(page.locator('#labHint')).toContainText('Choose Spectrum-X Ethernet');
  await expect(page.locator('#lab')).toHaveCount(0);

  await page.locator('#fabricNetwork button[data-n="spectrumx"]').click();
  await expect(fabric).toHaveAttribute('data-network', 'spectrumx');
  // Table 6 of the reference architecture: 8 leaves and 4 spines for two racks, which fill three four-switch racks
  await expect(fabric).toHaveAttribute('data-switches', '12');
  await expect(fabric).toHaveAttribute('data-ib-needed', '3');
  await expect(page.locator('#fabricStatus')).toHaveText('The 3 Ethernet racks hold every switch this fabric needs.');
  await expect(fabric).toContainText('288 × 400G');
  await expect(fabric).toContainText('Multimode optics, SR4');
  await expect(fabric).not.toContainText('DR4');
  await expect(page.locator('#fabricSkipped')).toContainText('GB200 NVL72: not modeled. No Spectrum-X design');

  const lab = page.locator('#lab');
  await expect(lab).toHaveAttribute('data-switches', '6');
  await expect(lab).toHaveAttribute('data-hosts', '2');
  await expect(lab).toHaveAttribute('data-links', '16');
  await expect(page.locator('#labSummary')).toContainText('6 switches, 2 hosts and 16 links. Needs about 14 vCPUs and 26 GiB');
  await expect(page.locator('#labOverTrial')).toHaveCount(0);
  await page.locator('#labHosts').selectOption('2');
  await expect(lab).toHaveAttribute('data-hosts', '4');
  await page.locator('#labPlane').selectOption('1');
  await page.locator('#labPreconfigure').check();

  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#labExport').click()]);
  expect(file.suggestedFilename()).toBe('datahall-air.json');
  await expect(page.locator('#labStatus')).toContainText('Saved datahall-air.json');
  const air = JSON.parse(readFileSync((await file.path())!, 'utf8'));
  expect([air.format, air.name]).toEqual(['JSON', 'datahall-gb300-plane2']);
  expect(Object.keys(air.content.nodes)).toHaveLength(10);
  expect(air.content.links).toHaveLength(24);
  expect(air.content.instructions.find((i: {node: string}) => i.node === 'spine01').data.post_commands[0]).toContain('nv config patch');

  // The network goes into the exchange formats and comes back from them
  const [json] = await Promise.all([page.waitForEvent('download'), page.locator('#layoutExport').click()]);
  const layout = JSON.parse(readFileSync((await json.path())!, 'utf8'));
  expect(layout.fabric).toMatchObject({network: 'spectrumx', unplaced: 0});
  expect(layout.fabric.planes[1].switches[5]).toMatchObject({role: 'spine', rack: 'R06_C03', slot: 4});
  const [usd] = await Promise.all([page.waitForEvent('download'), page.locator('#usdExport').click()]);
  const buffer = readFileSync((await usd.path())!);
  await page.locator('#fabricNetwork button[data-n="x800"]').click();
  await expect(fabric).toHaveAttribute('data-network', 'x800');
  await page.locator('#usdFile').setInputFiles({name: 'ethernet.usda', mimeType: 'text/plain', buffer});
  await expect(page.locator('#usdMsg')).toContainText('Imported 9 devices');
  await expect(fabric).toHaveAttribute('data-network', 'spectrumx');

  // The network travels in the share link and survives a reload
  expect(page.url()).toContain('gb300:0.3-1.3');
  expect(page.url()).toContain('@f:1_rail_sx');
  await page.reload();
  await openMode(page, 'design');
  await expect(fabric).toHaveAttribute('data-network', 'spectrumx');
  await expect(page.locator('#growthFabric')).toHaveAttribute('data-network', 'spectrumx');
  await expect(page.locator('#growthFabricTitle')).toHaveText('Spectrum-X Ethernet · Ethernet racks by phase');
  await expect(page.locator('#growthFabric li[data-phase="1"]')).toContainText('3 needed, 3 placed');
  expect(errors).toEqual([]);
});

test('Spectrum-X in Chinese: the rack details list the Ethernet switches', async ({page}) => {
  const errors = await openApp(page, `/?lang=zh${HALL}`);
  await page.locator('#palette button[data-t="sx"]').click();
  await expect(page.locator('#parts')).toHaveAttribute('data-parts', 'ethswitch:4');
  await expect(page.locator('#parts')).toContainText('4 台以太网交换机');
  await openMode(page, 'design');
  await page.locator('#fabricNetwork button[data-n="spectrumx"]').click();
  await expect(page.locator('#fabricStatus')).toHaveText('现有 3 个以太网机柜放得下这个网络需要的全部交换机。');
  await expect(page.locator('#lab')).toContainText('动手实验');
  expect(errors).toEqual([]);
});

test('Vera Rubin on Spectrum-X uses both eight-slot 800G racks and leaves the 400G rack alone', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=4,5,vr200:5.3-6.3-7.3,sx:3.5,sx6:5.5-6.5,@f:1_rail_sx');
  await openMode(page, 'design');
  const fabric = page.locator('#fabric');
  await expect(fabric).toHaveAttribute('data-switches', '12');
  await expect(fabric).toHaveAttribute('data-ib-needed', '2');
  await expect(fabric).toContainText('432 × 800G');
  await expect(fabric).toContainText('800G Ethernet racks (8 switches each)');
  await expect(page.locator('#fabricStatus')).toContainText('2 800G Ethernet racks');
  await expect(fabric).toContainText('Single-mode optics, DR4');
  await expect(fabric).not.toContainText('Multimode optics');
  await page.locator('#fabric3dPlane').selectOption('1');
  await expect(page.locator('#fabric3dCount')).toHaveText('8 bundles · 216 live links');
  await expect(page.locator('#lab')).toHaveAttribute('data-hosts', '3');
  await expect(page.locator('#growthFabric')).toContainText('800G · 2 needed, 2 placed');
  await page.locator('#palette button[data-t="sx6"]').click();
  await expect(page.locator('#parts')).toHaveAttribute('data-parts', 'ethswitch:8');
  expect(errors).toEqual([]);
});

for (const {type, hash, preconfigure} of AIR_SAMPLES){
  test(`DSX Air download matches the published ${type} example`, async ({page}) => {
    const errors = await openApp(page, '/?lang=en' + hash);
    await openMode(page, 'design');
    if (preconfigure) await page.locator('#labPreconfigure').check();
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#labExport').click()]);
    expect(readFileSync((await file.path())!, 'utf8')).toBe(readFileSync(new URL(type + '.json', AIR_DIR), 'utf8'));
    expect(errors).toEqual([]);
  });
}
