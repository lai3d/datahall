import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {CABLES, CATALOG} from '../src/catalog.ts';
import {cellPoint, clickCell, clickTop, layout, openApp, openMode} from './helpers.ts';

// The hall openApp starts from: the GB200 preset (8 racks in row 3, facilities in row 5), utility 2 MW, as a saved layout
const GB200_COUNT = 16;

test('loads in English with a passing capacity check and no errors', async ({page}) => {
  const errors = await openApp(page);
  await expect(page).toHaveTitle('GPU data hall builder');
  await expect(page.locator('#issues')).toContainText('All checks pass');
  await expect(page.locator('#hGpu')).toHaveText('576');
  await expect(page.locator('#growth tbody tr')).toHaveCount(1);
  await expect(page.locator('#n1')).toHaveCount(0);
  await openMode(page, 'drill');
  await expect(page.locator('#n1')).toContainText('Not N+1 redundant');
  const canvas = await page.locator('#stage canvas').boundingBox();
  expect(canvas!.width).toBeGreaterThan(600);
  // The stage bar and panel bar are for narrow screens only
  await expect(page.locator('#panelBar')).toBeHidden();
  expect((await layout(page)).items).toHaveLength(GB200_COUNT);
  expect(errors).toEqual([]);
});

test('switches to Chinese and remembers it after reload', async ({page}) => {
  await openApp(page);
  await page.locator('#lang button[data-lang="zh"]').click();
  await expect(page.locator('h1')).toHaveText('GPU 机房搭建模拟器');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('GPU 机房搭建模拟器');
});

test('places a device, then undo and redo', async ({page}) => {
  await openApp(page);
  await page.locator('#palette button[data-t="rpp"]').click();
  await clickCell(page, 1, 9);
  expect((await layout(page)).items).toContain('rpp@1,9');
  await page.locator('#undo').click();
  expect((await layout(page)).items).not.toContain('rpp@1,9');
  await page.locator('#redo').click();
  expect((await layout(page)).items).toContain('rpp@1,9');
});

test('places a whole row with two clicks', async ({page}) => {
  await openApp(page);
  await page.locator('#palette button[data-t="crah"]').click();
  await page.locator('#placeMode button[data-mode="row"]').click();
  await clickCell(page, 2, 9);
  await expect(page.locator('#placeHint')).toContainText('last cell');
  await clickCell(page, 9, 9);
  const row = (await layout(page)).items.filter(i => i.startsWith('crah@') && i.endsWith(',9'));
  expect(row).toHaveLength(8);
});

test('drags a rack to another row and undoes it', async ({page}) => {
  await openApp(page);
  const before = await layout(page);
  const grab = await cellPoint(page, 8, 3, 2.15), from = await cellPoint(page, 8, 3), to = await cellPoint(page, 8, 8);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(grab.x + (to.x - from.x) * i / 10, grab.y + (to.y - from.y) * i / 10);
  await page.mouse.up();
  // One rack left row 3 and landed on another empty cell (where exactly depends on perspective)
  const after = await layout(page);
  const racks = after.items.filter(i => i.startsWith('gb200@'));
  expect(racks).toHaveLength(8);
  expect(racks.filter(i => i.endsWith(',3'))).toHaveLength(7);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await layout(page)).items).toEqual(before.items);
});

test('failure drill: failing a CDU breaks liquid cooling, restore brings it back', async ({page}) => {
  await openApp(page);
  await openMode(page, 'drill');
  await clickTop(page, 5, 5);
  await expect(page.locator('#failToggle')).toHaveText('Mark failed');
  await page.keyboard.press('f');
  await expect(page.locator('#issues')).toContainText('Failure drill: 1 device');
  await expect(page.locator('#issues')).toContainText('Not enough liquid cooling');
  await expect(page.locator('#power')).toBeDisabled();
  await page.locator('#drillRestoreAll').click();
  await expect(page.locator('#issues')).toContainText('All checks pass');
});

test('a running hall shows a CDU failure until recovery and can power off during the drill', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#stagePower').click();
  await clickTop(page, 5, 5);
  await page.keyboard.press('f');
  await expect(page.locator('#verdict')).toHaveClass('bad');
  await expect(page.locator('#verdictStatus')).toHaveText('Powered on · 1 capacity issue');
  await expect(page.locator('#verdictReasons li')).toHaveText(['liquid cooling short']);
  await expect(page.locator('#stagePower')).toHaveText('Power off');
  await page.keyboard.press('f');
  await expect(page.locator('#verdictStatus')).toHaveText('Powered on');
  await expect(page.locator('#verdict')).toHaveClass('ok');
  await expect(page.locator('#verdictReasons')).toHaveCount(0);
  await page.keyboard.press('f');
  await page.locator('#stagePower').click();
  await expect(page.locator('#verdictStatus')).toHaveText('Cannot power on: 1 problem');
  await expect(page.locator('#power')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('an earlier phase shows the network shortfall while powered on @mobile', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh#layout=3,2,gb200:3.3,cdu:3.5,rpp:4.5,crah:5.5,ib:6.5,@2:6.5');
  await page.locator('#power').tap();
  await openMode(page, 'design');
  const first = page.locator('#viewPhase button[data-phase="1"]');
  await first.tap();
  const status = page.locator('#panelStatus');
  await expect(status).toHaveClass('bad');
  await expect(status).toContainText('已通电 · 1 项容量告警');
  await expect(status).toContainText('网络端口不足');
  await page.locator('#viewPhase button[data-phase="all"]').tap();
  await expect(status).toHaveClass('ok');
  await expect(status).toHaveText('已通电');
  await first.tap();
  await page.locator('#power').tap();
  await expect(status).toHaveText('不能通电：1 个问题');
  await expect(page.locator('#power')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('manual supply assignment is written to the share link', async ({page}) => {
  await openApp(page);
  await clickTop(page, 6, 3);
  const select = page.locator('#info select[data-feed="coolantSource"]');
  await expect(select).toBeVisible();
  const options = await select.locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value));
  const manual = options.find(v => v !== 'auto')!;
  await select.selectOption(manual);
  const l = await layout(page);
  expect(l.version).toBe(2);
  expect(l.extra.some(g => g.startsWith('@c:'))).toBe(true);
});

test('opens a share link with a layout', async ({page}) => {
  await openApp(page, '/?lang=en#layout=1,5,vr200:3.3-4.3,cdu:3.5,rpp:4.5');
  await expect(page.locator('#shareMsg')).toContainText('Loaded 4 devices from the share link, utility 5 MW');
  expect((await layout(page)).items).toEqual(['cdu@3,5', 'rpp@4,5', 'vr200@3,3', 'vr200@4,3']);
});

test('a corrupt saved layout still loads the page, keeping the valid devices', async ({page}) => {
  // Opened without a share link hash, so the saved layout is what loads
  const errors = await openApp(page);
  await page.evaluate(() => localStorage.setItem('dchall.v1', JSON.stringify({u: 3, list: [null, ['vr200', 3, 3], ['vr200', 'x', 3], ['nope', 1, 1], ['cdu', 3, 5, {phase: 99}]]})));
  await page.goto('about:blank');
  await page.goto('/?lang=en');
  await expect(page.locator('#issues li').first()).toBeVisible();
  expect((await layout(page)).items).toEqual(['cdu@3,5', 'vr200@3,3']);
  await page.evaluate(() => localStorage.setItem('dchall.v1', '{not json'));
  await page.goto('about:blank');
  await page.goto('/?lang=en');
  await expect(page.locator('#issues li').first()).toBeVisible();
  // Nothing usable is saved, so this is a first visit: the bare row of eight racks
  expect((await layout(page)).items).toHaveLength(8);
  expect(errors).toEqual([]);
});

test('rack comparison follows the utility feed, and the HUD shows a scale reference', async ({page}) => {
  const errors = await openApp(page);
  await expect(page.locator('#hScale')).toHaveText('≈ 4,300 DGX Sparks or 860 US homes');
  await expect(page.locator('#compare .cmp[data-t="gb200"]')).toContainText('12 racks, 864 GPUs');
  await expect(page.locator('#compare .cmp[data-t="gb200"]')).toHaveAttribute('aria-current', 'true');
  await page.locator('#utility button[data-u="5"]').click();
  await expect(page.locator('#compare .cmp[data-t="gb200"]')).toContainText('32 racks, 2,304 GPUs');
  await expect(page.locator('#compare .cmp[data-t="kyber"]')).toContainText('7 racks, 1,008 GPUs');
  expect(errors).toEqual([]);
});

test('load meters on CDUs and RPPs follow the load, and power flows along the links when powered on', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,5,vr200:3.3-4.3,cdu:3.5,rpp:4.5,ib:5.5,crah:6.5');
  const meters = () => page.evaluate(() => window.__datahall!.meters());
  // Two Vera Rubin racks and an IB rack: 359.04 kW of liquid heat on an 800 kW CDU, 388 kW on an 800 kW RPP
  expect(await meters()).toMatchObject({'3,5': {lit: 3, level: 'ok'}, '4,5': {lit: 3, level: 'ok'}});
  expect(await page.evaluate(() => window.__datahall!.flowDots())).toBe(0);
  await page.locator('#power').click();
  expect(await page.evaluate(() => { window.__datahall!.renderOnce(); return window.__datahall!.flowDots(); })).toBeGreaterThan(0);
  await page.locator('#power').click();
  expect(await page.evaluate(() => { window.__datahall!.renderOnce(); return window.__datahall!.flowDots(); })).toBe(0);
  // Five racks overload both
  await page.goto('about:blank');
  await page.goto('/?lang=en#layout=1,5,vr200:0.3-1.3-2.3-3.3-4.3,cdu:2.5,rpp:3.5');
  await page.waitForFunction(() => !!window.__datahall);
  expect(await meters()).toMatchObject({'2,5': {lit: 5, level: 'bad'}, '3,5': {lit: 5, level: 'bad'}});
  expect(errors).toEqual([]);
});

test('annual energy: price and average load change the yearly cost and are remembered', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  // GB200 preset at the default 8.62 ¢/kWh and 80% load
  await expect(page.locator('#energyCost')).toHaveText('$757K');
  await page.locator('#energyPrice').fill('0.12');
  await page.locator('#energyLoad').fill('60');
  await expect(page.locator('#energyCost')).toHaveText('$802K');
  await expect(page.locator('#energy')).toContainText('Annual PUE1.24');
  await page.reload();
  await expect(page.locator('#energyPrice')).toHaveValue('0.12');
  await expect(page.locator('#energyCost')).toHaveText('$802K');
  expect(errors).toEqual([]);
});

test('ownership estimate: the period and the maintenance assumption change the total and are remembered', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  // GB200 preset: $26.72M of hardware, three years of electricity at the default price, plus 5% of hardware a year
  await expect(page.locator('#ownershipTotal')).toHaveText('$33.00M');
  await page.locator('#ownershipYears').selectOption('5');
  await expect(page.locator('#ownershipTotal')).toHaveText('$37.19M');
  await page.locator('#ownershipMaint').fill('0');
  await expect(page.locator('#ownershipTotal')).toHaveText('$30.51M');
  // The band says what the estimate is worth: it brackets the total
  await expect(page.locator('#ownershipBand')).toContainText('lands between');
  await page.reload();
  await expect(page.locator('#ownershipYears')).toHaveValue('5');
  await expect(page.locator('#ownershipMaint')).toHaveValue('0');
  await expect(page.locator('#ownershipTotal')).toHaveText('$30.51M');
  expect(errors).toEqual([]);
});

test('methodology dialog opens from the header and from section links, and closes with Esc', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#methodOpen').click();
  const dialog = page.locator('#method');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#m-pue .formula')).toContainText('liquid-cooled heat × 0.08 + air-cooled heat × 0.30 + IT × 0.05');
  await expect(dialog.locator('#m-checks')).toContainText('800 kW each');
  await expect(dialog.locator('#m-devices li[data-t="vr200"]')).toContainText('Vera Rubin NVL72');
  // Compare actual URLs for every device and cable, including entries with unlinked estimates.
  const sources = await dialog.locator('#m-devices li[data-t], #m-fabric li[data-cable]').evaluateAll(rows =>
    Object.fromEntries(rows.map(row => [row.getAttribute('data-t') ?? row.getAttribute('data-cable'),
      Array.from(row.querySelectorAll('.sources a'), a => a.getAttribute('href'))])));
  expect(sources).toEqual(Object.fromEntries([...CATALOG, ...CABLES].map(t =>
    [t.id, t.sources.flatMap(s => s.url ? [s.url] : [])])));
  await expect(dialog.locator('#m-devices li[data-t="vr200"] .sources')).toContainText('range in sources: power 187–227 kW, estimated price $5–7M');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.locator('button[data-method="planning"]').click();
  await expect(dialog.locator('#m-planning')).toBeInViewport();
  await page.keyboard.press('Escape');
  await openMode(page, 'design');
  await page.locator('button[data-method="fabric"]').click();
  await expect(dialog.locator('#m-fabric')).toBeInViewport();
  await page.locator('#methodClose').click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('repair suggestion: one click adds the missing units, and undo takes them away', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3');
  await expect(page.locator('#repair')).toContainText('Add 2 RPPs, 2 CDUs, 2 in-row coolers and 2 IB switch racks.');
  await page.locator('#repairApply').click();
  await expect(page.locator('#issues')).toContainText('All checks pass');
  await expect(page.locator('#repair')).toHaveCount(0);
  expect((await layout(page)).items).toHaveLength(16);
  await page.locator('#undo').click();
  expect((await layout(page)).items).toHaveLength(8);
  await expect(page.locator('#repair')).toBeVisible();
  expect(errors).toEqual([]);
});

test('repair suggestion: when the feed is the limit, raise it or remove racks instead', async ({page}) => {
  const racks = Array.from({length: 16}, (_, x) => `${x}.3`).join('-');
  const errors = await openApp(page, `/?lang=en#layout=1,2,vr200:${racks}`);
  await expect(page.locator('#repair .repair-option[data-option="0"]')).toContainText('Raise the utility feed to 5 MW, then add');
  await expect(page.locator('#repair .repair-option[data-option="1"]')).toContainText('Or: Remove 8 × Vera Rubin NVL72 from the end of the rows, then add');
  await page.locator('#repairApplyAlt').click();
  await expect(page.locator('#issues')).toContainText('All checks pass');
  const l = await layout(page);
  expect(l.utility).toBe(2);
  expect(l.items.filter(i => i.startsWith('vr200@'))).toHaveLength(8);
  expect(errors).toEqual([]);
});

test('start from a goal: generates a hall that passes, explains the limit, and can be undone', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  const before = (await layout(page)).items;
  await page.locator('#goalType').selectOption('gb200');
  await page.locator('#goalGpus').fill('576');
  await page.locator('#goalUtility').selectOption('2');
  await page.locator('#goalGenerate').click();
  await expect(page.locator('#goalMsg')).toHaveText('Placed 8 × GB200 NVL72 (576 GPUs) with 2 RPPs, 2 CDUs, 2 in-row coolers and 2 IB switch racks.');
  await expect(page.locator('#issues')).toContainText('All checks pass');
  expect((await layout(page)).items.filter(i => i.startsWith('gb200@'))).toHaveLength(8);

  await page.locator('#goalType').selectOption('vr200');
  await page.locator('#goalGpus').fill('2000');
  await page.locator('#goalUtility').selectOption('5');
  await page.locator('#goalN1').check();
  await page.locator('#goalGenerate').click();
  await expect(page.locator('#goalMsg')).toContainText('Placed 21 × Vera Rubin NVL72');
  await expect(page.locator('#goalMsg')).toContainText('with more racks the hall could not stay N+1 redundant');
  await openMode(page, 'drill');
  await expect(page.locator('#n1')).toContainText('N+1 redundant:');
  await openMode(page, 'design');
  expect((await layout(page)).utility).toBe(5);

  await page.locator('#undo').click();
  await page.locator('#undo').click();
  expect((await layout(page)).items).toEqual(before);
  await expect(page.locator('#goalMsg')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('scenario: fix the bare rack row, power on, and read the conclusion', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#scenarios button[data-scenario="powerOn"]').click();
  await expect(page.locator('#scenario')).toContainText('Eight GB200 racks are on the floor');
  expect((await layout(page)).items).toHaveLength(8);
  await page.locator('#repairApply').click();
  await expect(page.locator('#scenario')).not.toHaveAttribute('data-done', 'true');
  await page.locator('#power').click();
  await expect(page.locator('#scenario')).toHaveAttribute('data-done', 'true');
  await expect(page.locator('#scenario')).toContainText('Powered on: 576 GPUs');
  await expect(page.locator('#scenarioShare')).toBeVisible();
  await page.locator('#undo').click();
  await expect(page.locator('#scenario')).not.toHaveAttribute('data-done', 'true');
  await expect(page.locator('#scenario')).not.toContainText('Powered on');
  await expect(page.locator('#scenarioShare')).toHaveCount(0);
  await page.locator('#redo').click();
  await expect(page.locator('#scenarioShare')).toHaveCount(0);
  await page.locator('#stagePower').click();
  await expect(page.locator('#scenarioShare')).toBeVisible();
  await page.locator('#stagePower').click();
  await expect(page.locator('#scenarioShare')).toHaveCount(0);
  await page.locator('#scenarioExit').click();
  await expect(page.locator('#scenario')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('scenario: rebuild the same feed with newer racks using the goal generator', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#scenarios button[data-scenario="sameFeed"]').click();
  await expect(page.locator('#scenario')).toContainText('largest GB200 hall a 2 MW feed can run');
  await page.locator('#goalType').selectOption('vr200');
  await page.locator('#goalGpus').fill('2000');
  await page.locator('#goalUtility').selectOption('2');
  await page.locator('#goalGenerate').click();
  // Generating from a goal is part of this lesson, so it does not leave the scenario
  await expect(page.locator('#scenario')).toHaveAttribute('data-done', 'true');
  await expect(page.locator('#scenario')).toContainText('On the same 2 MW feed: 8 Vera Rubin racks with 576 GPUs, against 12 GB200 racks with 864 GPUs.');
  expect(errors).toEqual([]);
});

test('repair suggestion: while viewing a phase, the new units join that phase', async ({page}) => {
  // Phase 1 has eight bare racks; phase 2 adds two more. Viewing phase 1 and applying must fix phase 1 itself
  const errors = await openApp(page, '/?lang=en#layout=3,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3-12.3-13.3,@2:12.3-13.3');
  await openMode(page, 'design');
  // New devices are set to go into phase 2, but the repair is for phase 1, so its units must land in phase 1
  await page.locator('#placePhase button[data-phase="2"]').click();
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await page.locator('#repairApply').click();
  await expect(page.locator('#growth tbody tr[data-phase="1"]')).toContainText('OK');
  await expect(page.locator('#issues')).toContainText('All checks pass');
  expect(errors).toEqual([]);
});

test('growth plan: moving a rack to phase 2 adds a phase row', async ({page}) => {
  await openApp(page);
  await openMode(page, 'design');
  await clickTop(page, 6, 3);
  await page.locator('#itemPhase').selectOption('2');
  await expect(page.locator('#growth tbody tr')).toHaveCount(2);
  expect((await layout(page)).extra).toContain('@2:6.3');
  await page.locator('#growth tbody tr[data-phase="1"]').click();
  await expect(page.locator('#issues')).toContainText('Showing the hall as of phase 1');
});

test('both exports use the complete network plan and USD restores the Design settings', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=3,2,gb300:3.3,ib:4.5-5.5-6.5,@2:6.5');
  await openMode(page, 'design');
  const ratio = page.locator('#fabricOversub button[data-r="2"]');
  await ratio.click();
  await page.locator('#viewPhase button[data-phase="1"]').click();
  await expect(page.locator('#fabric3dCount')).toHaveText('0 bundles · 0 live links');

  const [json] = await Promise.all([page.waitForEvent('download'), page.locator('#layoutExport').click()]);
  const {fabric} = JSON.parse(readFileSync((await json.path())!, 'utf8'));
  expect(fabric).toMatchObject({oversubscription: 2, railOptimized: true, unplaced: 0});
  expect(fabric.planes[0].switches[4]).toMatchObject({role: 'spine', rack: 'R06_C07', slot: 1});
  expect(fabric.planes[0].trunks[0]).toEqual({from: 0, to: 4, count: 9});

  const [usd] = await Promise.all([page.waitForEvent('download'), page.locator('#usdExport').click()]);
  const buffer = readFileSync((await usd.path())!);
  expect(buffer.toString()).toContain('int3[] dchall:trunkLinks = [(0, 4, 9)');
  await page.locator('#fabricRails').uncheck();
  await page.locator('#fabricOversub button[data-r="1"]').click();
  await page.locator('#usdFile').setInputFiles({name: 'plan.usda', mimeType: 'text/plain', buffer});
  await expect(page.locator('#usdMsg')).toContainText('Imported 4 devices');
  await expect(ratio).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#fabricRails')).toBeChecked();
  await expect(page.locator('#fabric3dCount')).toHaveText('4 bundles · 36 live links');
  expect(errors).toEqual([]);
});

test('imports the sample .usda and exports OpenUSD and layout.json', async ({page}) => {
  await openApp(page);
  await page.locator('#usdFile').setInputFiles(new URL('../../samples/datahall.usda', import.meta.url).pathname);
  await expect(page.locator('#usdMsg')).toContainText('Imported 17 devices from datahall.usda, utility 5 MW');

  const [usd] = await Promise.all([page.waitForEvent('download'), page.locator('#usdExport').click()]);
  expect(usd.suggestedFilename()).toBe('datahall.usda');
  const usda = readFileSync((await usd.path())!, 'utf8');
  expect(usda.startsWith('#usda 1.0')).toBe(true);
  expect(usda.match(/def Xform "R\d\d_C\d\d"/g)).toHaveLength(17);
  // Provenance: both exports identify the catalog and model behind the figures
  expect(usda).toMatch(/string "dchall:catalogVersion" = "\d{4}-\d{2}-\d{2}"/);
  expect(usda).toMatch(/string "dchall:modelVersion" = "[^"]+"/);

  const [json] = await Promise.all([page.waitForEvent('download'), page.locator('#layoutExport').click()]);
  expect(json.suggestedFilename()).toBe('layout.json');
  const layoutJson = JSON.parse(readFileSync((await json.path())!, 'utf8'));
  expect(layoutJson.equipment).toHaveLength(17);
  expect(layoutJson.catalogVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(layoutJson.modelVersion).toBeTruthy();
  await page.locator('#methodOpen').click();
  await expect(page.locator('#methodVersions')).toContainText(`Catalog version ${layoutJson.catalogVersion}, capacity model ${layoutJson.modelVersion}`);
});

test('exports a self-contained architecture report', async ({page}) => {
  const errors = await openApp(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#reportExport').click()]);
  expect(download.suggestedFilename()).toBe('datahall-report.html');
  const html = readFileSync((await download.path())!, 'utf8');
  expect(html).toContain('Data hall architecture report');
  expect(html).toContain('576');                                  // GPUs of the default GB200 preset
  expect(html).toMatch(/Catalog version \d{4}-\d{2}-\d{2}, capacity model [^.]+\./);
  expect(html).toContain('<img src="data:image/png;base64,');     // the 3D view travels inside the file
  expect(html).not.toMatch(/<script|<link/);                      // self-contained: nothing is fetched when it opens
  expect(html.trimEnd().endsWith('</html>')).toBe(true);
  await expect(page.locator('#usdMsg')).toContainText('Exported datahall-report.html');
  expect(errors).toEqual([]);
});

// Accessibility: the 3D view has a keyboard path of its own, the landmarks name the app, and the
// capacity verdict is announced. These cover WCAG 2.1.1 (keyboard) and the live-region findings
test('places a device with the keyboard alone, never clicking the 3D view', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#palette button[data-t="rpp"]').press('Enter');
  const canvas = page.locator('#stage canvas');
  await expect(canvas).toHaveAttribute('role', 'application');
  await expect(canvas).toHaveAttribute('tabindex', '0');
  await canvas.focus();
  // The cursor appears in the middle of the hall (column 9, row 6), where the preset has an RPP
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#cursorStatus')).toHaveText('Cursor on RPP power panel at column 9, row 6');
  // Two cells towards the front is empty floor: Enter places the chosen device there
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#cursorStatus')).toHaveText('Cursor on the empty cell at column 9, row 8');
  await page.keyboard.press('Enter');
  expect((await layout(page)).items).toContain('rpp@8,7');
  // Enter on an occupied cell selects that device instead
  await page.keyboard.press('Enter');
  await expect(page.locator('#info')).toContainText('RPP power panel, column 9, row 8');
  // Esc steps back one level at a time: the chosen device type, the selection, then the view itself
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#del')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(canvas).not.toBeFocused();
  expect(errors).toEqual([]);
});

test('places a whole row with the keyboard', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#palette button[data-t="crah"]').press('Enter');
  await page.locator('#placeMode button[data-mode="row"]').press('Enter');
  await page.locator('#stage canvas').focus();
  await page.keyboard.press('ArrowDown');      // cursor at column 9, row 6
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');   // down to row 10, the last one
  await page.keyboard.press('Enter');          // first cell of the row
  await expect(page.locator('#placeHint')).toContainText('last cell');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const row = (await layout(page)).items.filter(i => i.startsWith('crah@') && i.endsWith(',9'));
  expect(row).toHaveLength(4);
  expect(errors).toEqual([]);
});

test('the panel is the main landmark and the stage is only the 3D view', async ({page}) => {
  await openApp(page);
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('main')).toHaveAttribute('id', 'panel');
  await expect(page.locator('#stage')).toHaveJSProperty('tagName', 'DIV');
});

test('the capacity verdict and the result messages are announced', async ({page}) => {
  await openApp(page);
  await expect(page.locator('#issues')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#shareMsg')).toHaveAttribute('role', 'status');
  await expect(page.locator('#usdMsg')).toHaveAttribute('role', 'status');
  // The HUD is three numbers and a sentence: with the verdict announced, it no longer speaks on every edit
  await expect(page.locator('#hud')).not.toHaveAttribute('aria-live', /.*/);
});

test('keyboard: focus stays on the button after activating it', async ({page}) => {
  await openApp(page);
  await page.locator('#utility button[data-u="5"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#utility button[data-u="5"]')).toBeFocused();
  await expect(page.locator('#utility button[data-u="5"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await layout(page)).utility).toBe(5);
});

test('saves the 3D view as a PNG image', async ({page}) => {
  const errors = await openApp(page);
  const button = page.locator('#imageSave');
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^datahall-\d{4}-\d{2}-\d{2}\.png$/);
  const png = readFileSync(await download.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  // A blank canvas compresses to a few hundred bytes; the rendered hall is far larger
  expect(png.length).toBeGreaterThan(20_000);
  await expect(page.locator('#shareMsg')).toContainText('Saved the 3D view');
  expect(errors).toEqual([]);
});

test('powers on and off', async ({page}) => {
  await openApp(page);
  await page.locator('#power').click();
  await expect(page.locator('#power')).toHaveText('Powered on, click to power off');
  await page.locator('#power').click();
  await expect(page.locator('#power')).toHaveText('Power on');
});

test('mobile: loads without horizontal scrolling and the panel is reachable @mobile', async ({page}) => {
  const errors = await openApp(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.locator('#power').scrollIntoViewIfNeeded();
  await expect(page.locator('#power')).toBeVisible();
  await expect(page.locator('#issues')).toContainText('All checks pass');
  expect(errors).toEqual([]);
});

test('mobile: tap placement shows feedback on the stage, and the selected device can be removed there @mobile', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#palette button[data-t="rpp"]').click();
  await expect(page.locator('#stageBar')).toContainText('Placing RPP');
  const p = await cellPoint(page, 2, 8);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('#stageBar')).toContainText('Placed RPP');
  expect((await layout(page)).items).toContain('rpp@2,8');
  await page.locator('#barDone').click();
  await expect(page.locator('#stageBar')).toBeHidden();
  const top = await cellPoint(page, 2, 8, 1.2);
  await page.touchscreen.tap(top.x, top.y);
  await expect(page.locator('#stageBar')).toContainText('column 3, row 9');
  await page.locator('#barRemove').click();
  expect((await layout(page)).items).not.toContain('rpp@2,8');
  await expect(page.locator('#stageBar')).toBeHidden();
  expect(errors).toEqual([]);
});

test('mobile: the panel folds away to give the 3D view the screen @mobile', async ({page}) => {
  const errors = await openApp(page);
  await expect(page.locator('#panelStatus')).toHaveText('All checks pass');
  const before = (await page.locator('#stage').boundingBox())!.height;
  await page.locator('#panelToggle').click();
  await expect(page.locator('#panelToggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#power')).toBeHidden();
  expect((await page.locator('#stage').boundingBox())!.height).toBeGreaterThan(before * 1.5);
  await page.locator('#panelToggle').click();
  await expect(page.locator('#power')).toBeAttached();
  await page.locator('#power').scrollIntoViewIfNeeded();
  await expect(page.locator('#power')).toBeVisible();
  expect(errors).toEqual([]);
});

test('back-end fabric: switches and cables for GB300, the options change the plan, other racks are left out', async ({page}) => {
  const racks = [0, 1, 2, 3, 4, 5, 6, 7].map(x => `${x}.3`).join('-');
  const errors = await openApp(page, `/?lang=en#layout=1,5,gb300:${racks},ib:0.5-1.5-2.5,gb200:0.7`);
  await openMode(page, 'design');
  const fabric = page.locator('#fabric');
  // One scalable unit of GB300: 8 leaves and 4 spines, six IB racks, where three satisfy the port check for every GPU
  await expect(fabric).toHaveAttribute('data-switches', '12');
  await expect(fabric).toHaveAttribute('data-ib-needed', '6');
  await expect(page.locator('#fabricStatus')).toContainText('The port check passes with 864 ports for 648 GPUs, but this fabric needs 6 IB racks and the hall has 3.');
  await expect(page.locator('#fabricSkipped')).toContainText('GB200 NVL72: not modeled');
  await expect(fabric).toContainText('Single-mode optics, DR4');
  await page.locator('#fabricOversub button[data-r="3"]').click();
  await expect(page.locator('#fabricOversub button[data-r="3"]')).toHaveAttribute('aria-pressed', 'true');
  expect(Number(await fabric.getAttribute('data-switches'))).toBeLessThan(12);
  await page.locator('#fabricRails').uncheck();
  await expect(page.locator('#fabricRails')).not.toBeChecked();
  // View state only: the layout in the link does not change
  expect(page.url()).toContain(`gb300:${racks}`);
  expect(errors).toEqual([]);
});

test('Vera Rubin uses the SuperPOD spine count only in rail-optimized mode', async ({page}) => {
  const racks = Array.from({length: 16}, (_, x) => `${x}.3`).join('-');
  const errors = await openApp(page, `/?lang=en#layout=1,5,vr200:${racks}`);
  await openMode(page, 'design');
  const fabric = page.locator('#fabric');
  await expect(fabric).toHaveAttribute('data-ib-needed', '25');
  await expect(fabric).toContainText('16 leaves, 9 spines in each of 2 planes');
  await page.locator('#fabricRails').uncheck();
  await expect(fabric).toHaveAttribute('data-ib-needed', '24');
  await expect(fabric).toContainText('16 leaves, 8 spines in each of 2 planes');
  expect(errors).toEqual([]);
});

test('device details distinguish scale-up trays and flag illustrative racks', async ({page}) => {
  const errors = await openApp(page, '/?lang=en#layout=1,5,gb300:4.3,helios:6.3,ib:8.3,kyber:10.3,vr200:12.3');
  await clickTop(page, 4, 3);
  await expect(page.locator('#parts')).toHaveAttribute('data-parts', 'compute:18,nvswitch:9,power:8,tor:2');
  await expect(page.locator('#parts')).toContainText('18 compute trays (1U), each with 4 GPUs and 2 CPUs');
  await expect(page.locator('#parts')).toContainText('2 top-of-rack management switches');
  await clickTop(page, 12, 3);
  await expect(page.locator('#parts')).toContainText('9 NVLink switch trays (1U)');
  await expect(page.locator('#parts')).toContainText('4 power shelves (3U), each rated at 110 kW');
  await clickTop(page, 8, 3);
  await expect(page.locator('#parts')).toContainText('2 InfiniBand switches (4U), each with 144 ports');
  await clickTop(page, 6, 3);
  await expect(page.locator('#parts')).toContainText('18 compute trays, each with 4 GPUs and 1 CPU');
  await expect(page.locator('#parts')).toContainText('6 scale-up switch trays');
  await expect(page.locator('#parts')).toContainText('8 power shelves rated at 74 kW each');
  await clickTop(page, 10, 3);
  await expect(page.locator('#parts')).toHaveAttribute('data-parts', 'none');
  expect(errors).toEqual([]);
});

test('panel groups: Learn opens first, the choice is remembered, arrow keys move between tabs, a scenario opens the tools it needs', async ({page}) => {
  const errors = await openApp(page);
  await expect(page.locator('#tab-learn')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#scenarios')).toBeVisible();
  await expect(page.locator('#energy')).toBeHidden();
  await openMode(page, 'design');
  await expect(page.locator('#energy')).toBeVisible();
  await expect(page.locator('#scenarios')).toBeHidden();
  await page.reload();
  await expect(page.locator('#tab-design')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#tab-design').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-drill')).toBeFocused();
  await expect(page.locator('#mode-drill')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-learn')).toHaveAttribute('aria-selected', 'true');
  // The redundancy lesson needs the N+1 check, which lives under Drill
  await page.locator('#scenarios button[data-scenario="redundancy"]').click();
  await expect(page.locator('#tab-drill')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#n1')).toBeVisible();
  expect(errors).toEqual([]);
});

test('compare designs: pin a hall, change it, swap back, and compare with a share link', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  await expect(page.locator('#designs')).toContainText('Nothing pinned yet.');
  await page.locator('#designsPin').click();
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', '16');
  // Same hall on both sides: no change anywhere
  await expect(page.locator('#designs tr[data-metric="gpus"] .delta')).toHaveText('=');
  // Load the Vera Rubin preset from Learn and come back
  await openMode(page, 'learn');
  await page.locator('button[data-preset="rubin"]').click();
  await openMode(page, 'design');
  const gpus = page.locator('#designs tr[data-metric="gpus"] .delta');
  await expect(gpus).toHaveAttribute('data-verdict', /better|worse/);
  await expect(page.locator('#designs tr[data-metric="utilityMw"]')).toContainText('2 MW');
  await expect(page.locator('#designs tr[data-metric="status"]')).toContainText('Passes');
  // The pinned hall survives a reload
  await page.reload();
  await page.waitForFunction(() => !!window.__datahall);
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', '16');
  // Swap: the GB200 hall comes back for editing, the Rubin one is pinned, and undo reverses it
  const rubin = (await layout(page)).items;
  await page.locator('#designsSwap').click();
  await expect(page.locator('#hGpu')).toHaveText('576');
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', String(rubin.length));
  await page.locator('#undo').click();
  expect((await layout(page)).items).toEqual(rubin);
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', '16');
  await expect(page.locator('#designsMsg')).toHaveCount(0);
  await page.locator('#redo').click();
  await expect(page.locator('#hGpu')).toHaveText('576');
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', String(rubin.length));
  await page.locator('#undo').click();
  // A share link can be the other side
  await page.locator('#designsLink').fill('https://example.org/#layout=1,5,vr200:3.3-4.3,cdu:3.5,rpp:4.5');
  await page.locator('#designsLinkGo').click();
  await expect(page.locator('#designsMsg')).toHaveText('Pinned the hall from the link (4 devices).');
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', '4');
  await page.locator('#designsLink').fill('https://example.org/');
  await page.locator('#designsLinkGo').click();
  await expect(page.locator('#designsMsg')).toHaveText('That is not a share link with a hall in it.');
  await page.locator('#designsClear').click();
  await expect(page.locator('#designs')).toContainText('Nothing pinned yet.');
  expect(errors).toEqual([]);
});

test('theme switch: dark is remembered across a reload, and switching back follows the system again', async ({page}) => {
  const errors = await openApp(page);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await expect(page.locator('#theme')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#theme').click();
  await expect(page.locator('#theme')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await bg()).not.toBe(light);
  await page.reload();
  await expect(page.locator('#theme')).toHaveAttribute('aria-pressed', 'true');
  expect(await bg()).not.toBe(light);
  // The system here is light, so choosing light again drops the stored choice
  await page.locator('#theme').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  expect(await page.evaluate(() => localStorage.getItem('datahall.theme'))).toBeNull();
  expect(await bg()).toBe(light);
  expect(errors).toEqual([]);
});

test('hovering a device names it, and the label goes when the pointer leaves it', async ({page}) => {
  await openApp(page);
  const cdu = await cellPoint(page, 4, 5, 1);
  await page.mouse.move(cdu.x, cdu.y);
  await expect(page.locator('#hoverTip')).toHaveText('CDU coolant unit · cools 800 kW');
  const rack = await cellPoint(page, 11, 3, 2.15);
  await page.mouse.move(rack.x, rack.y);
  await expect(page.locator('#hoverTip')).toHaveText('GB200 NVL72 · 125 kW, 72 GPU');
  const floor = await cellPoint(page, 1, 8);
  await page.mouse.move(floor.x, floor.y);
  await expect(page.locator('#hoverTip')).toBeHidden();
});

test('a loaded hall is framed: the camera moves in on the devices, and an empty hall shows the whole floor', async ({page}) => {
  // The e2e build frames only when asked, so the other tests can click cells anywhere on the grid
  await openApp(page, '/?lang=en&frame');
  const span = async () => { const a = await cellPoint(page, 4, 3), b = await cellPoint(page, 11, 3); return Math.hypot(a.x - b.x, a.y - b.y); };
  const framed = await span();
  await page.locator('[data-preset="empty"]').click();
  const whole = await span();
  expect(framed).toBeGreaterThan(whole * 1.3);
  // Undo brings the hall back but leaves the camera alone; Reset view frames it again
  await page.locator('#undo').click();
  expect(await span()).toBeCloseTo(whole, 0);
  await page.locator('#camReset').click();
  expect(await span()).toBeCloseTo(framed, 0);
});

test('a swap restores the linked pin, its metadata and both layouts through undo, redo and reload', async ({page}) => {
  const errors = await openApp(page);
  await openMode(page, 'design');
  const savedPair = () => page.evaluate(() => ({
    draft: JSON.parse(localStorage.getItem('dchall.v1')!),
    pinned: JSON.parse(localStorage.getItem('datahall.pinned')!),
  }));
  await page.locator('#designsLink').fill('https://example.org/#layout=3,5,vr200:3.3,cdu:3.5,@c:3.3_3.5,@2:3.3');
  await page.locator('#designsLinkGo').click();
  const original = await savedPair();
  expect(original.pinned.from).toBe('link');
  await page.locator('#designsSwap').click();
  const swapped = await savedPair();
  expect(swapped.draft).toEqual(original.pinned.layout);
  expect(swapped.pinned.layout).toEqual(original.draft);
  expect(swapped.pinned.from).toBe('pin');

  // Undo an ordinary edit first. Only the next undo should change the pin.
  await page.locator('#utility button[data-u="10"]').click();
  await page.locator('#undo').click();
  expect(await savedPair()).toEqual(swapped);
  await page.locator('#undo').click();
  expect(await savedPair()).toEqual(original);
  await expect(page.locator('#designsFrom')).toContainText('Pinned from a share link');
  await page.locator('#redo').click();
  expect(await savedPair()).toEqual(swapped);
  await page.reload();
  await page.waitForFunction(() => !!window.__datahall);
  expect(await savedPair()).toEqual(swapped);
  await expect(page.locator('#designs')).toHaveAttribute('data-pinned', '16');
  expect(await layout(page)).toMatchObject({utility: 5, extra: ['@c:3.3_3.5', '@2:3.3']});

  // The reverse swap is a new edit. A later explicit unpin survives undo and redo.
  await page.locator('#designsSwap').click();
  await page.locator('#designsClear').click();
  await page.locator('#undo').click();
  expect(await savedPair()).toEqual({draft: swapped.draft, pinned: null});
  await page.locator('#redo').click();
  expect(await savedPair()).toEqual({draft: original.draft, pinned: null});
  expect(errors).toEqual([]);
});
