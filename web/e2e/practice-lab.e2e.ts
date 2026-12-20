// The in-browser practice lab: topology, terminal and link failures, through the real panel
import {expect, test, type Page} from '@playwright/test';
import {openApp, openMode} from './helpers.ts';

const HALL = '#layout=4,2,gb300:0.3-1.3,sx:0.5-1.5-2.5,cdu:8.5,rpp:9.5,@f:1_rail_sx';

for (const lang of ['en', 'zh']){
  test(`exercise guide compares goals without changing a numbered case in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=case-v1-18`);
    const names = lang === 'zh' ? ['基础配置', '引导排障', '盲测与混合练习', 'EVPN 与 RoCE']
      : ['Configuration basics', 'Guided troubleshooting', 'Blind and mixed challenges', 'EVPN and RoCE'];
    const mode = page.locator('#simMode'), description = page.locator('#simModeDescription');
    const compare = page.locator('#simCompareGoals'), guide = page.locator('#simOtherGoals');
    const input = page.locator('#simInput'), id = page.locator('#simCaseId');
    const url = page.url();
    await expect(mode).toHaveAccessibleName(lang === 'zh' ? '练习' : 'Exercise');
    await expect(mode).toHaveValue('challenge');
    expect(await mode.locator('optgroup').evaluateAll(groups => groups.map(g => g.getAttribute('label')))).toEqual(names);
    await expect(mode.locator('option')).toHaveCount(17);
    await expect(description.locator('strong')).toHaveText(names[2]);
    await expect(mode).toHaveAccessibleDescription(await description.innerText());
    await expect(id).toContainText('18');
    await input.fill('unfinished command');
    await expect(guide).toBeHidden();
    await compare.press('Enter');
    await expect(compare).toHaveAttribute('aria-expanded', 'true');
    await expect(guide).toBeVisible();
    await expect(guide.locator('dt')).toHaveText([names[0], names[1], names[3]]);
    await expect(guide.locator('dd')).toHaveCount(3);
    await expect(guide).not.toContainText(/Bad peer AS|remote-as|对端 AS|nv set|leaf01|spine01/);
    await expect(page.locator('#simReview, #simChecks, #simDebrief')).toHaveCount(0);
    await compare.press('Space');
    await expect(guide).toBeHidden();
    await expect(input).toHaveValue('unfinished command');
    expect(page.url()).toBe(url);
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await expect(mode).toHaveValue('challenge');
    await expect(id).toContainText('18');
    await expect(input).toHaveValue('unfinished command');
    await expect(description.locator('strong')).toHaveText(names[2]);
    await compare.click();
    await mode.selectOption('repair');
    await expect(guide).toBeHidden();
    await expect(description.locator('strong')).toHaveText(names[1]);
    await expect(input).toHaveValue('');
    await mode.press('Home');
    await expect(mode).toHaveValue('ready');
    await expect(description.locator('strong')).toHaveText(names[0]);
    await mode.press('ArrowDown');
    await expect(mode).toHaveValue('empty');
    await expect(input).toBeFocused();
    await mode.press('End');
    await expect(mode).toHaveValue('roce');
    await expect(description.locator('strong')).toHaveText(names[3]);
    await expect(page.locator('#simRoceNext')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('the menu and guide offer EVPN only when the plane has two hosts', async ({page}) => {
  const errors = await openApp(page, '/?lang=en' + HALL.replace('0.3-1.3', '0.3'));
  await openMode(page, 'design');
  const open = page.locator('#simOpen'), mode = page.locator('#simMode'), guide = page.locator('#simOtherGoals');
  await open.click();
  await expect(page.locator('#lab')).toHaveAttribute('data-hosts', '1');
  await expect(mode.locator('option[value=ecmp]')).toHaveCount(0);
  await expect(mode.locator('option[value=evpn]')).toHaveCount(0);
  await expect(mode.locator('option[value="evpn-l3"]')).toHaveCount(0);
  await expect(mode.locator('option[value=roce]')).toHaveCount(1);
  await page.locator('#simCompareGoals').click();
  await expect(guide).not.toContainText('EVPN');
  await expect(guide.locator('dt').last()).toHaveText('RoCE');
  await mode.selectOption('roce');
  await expect(page.locator('#simModeDescription')).not.toContainText('EVPN');
  await page.locator('#simClose').click();
  await page.locator('#labHosts').selectOption('2');
  await open.click();
  await expect(page.locator('#lab')).toHaveAttribute('data-hosts', '2');
  await mode.selectOption('evpn');
  await expect(page.locator('#simModeDescription strong')).toHaveText('EVPN and RoCE');
  await expect(page.locator('#simEvpnNext')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const lang of ['en', 'zh']){
  test(`first network checks compare live paths, preserve drafts and resume in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab`);
    const zh = lang === 'zh';
    const sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const guide = page.locator('#simFirst'), start = page.locator('#simFirstStart');
    const step = (name: string) => expect(guide).toHaveAttribute('data-step', name);
    const cable = page.locator('[data-link="leaf01:swp3"]');
    const probe = page.locator('#simFirstProbe'), link = page.locator('#simFirstLink');
    const trace = guide.locator('#simFirstTrace'), paths = guide.locator('#simFirstPaths');
    const initial = paths.locator('[data-phase="before"]'), remaining = paths.locator('[data-phase="after"]');
    await expect(guide).toHaveCount(0);
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('leaf draft');
    await page.locator('[data-sim-node="spine02"]').click();
    await input.fill('spine draft');
    const before = await log.innerText();
    await start.click();
    await step('neighbors');
    expect(await log.innerText()).toBe(before);
    await expect(input).toHaveValue('spine draft');
    await probe.press('Enter');
    await step('ping');
    await expect(sim).toHaveAttribute('data-node', 'leaf01');
    await expect(input).toHaveValue('leaf draft');
    await expect(log).toContainText(/swp3 +65200 +established/);
    await expect(guide).toContainText('swp4');
    await probe.click();
    await step('cut');
    await expect(log).toContainText('3 received');
    await expect(paths).toHaveCount(0);
    await trace.press('Enter');
    await step('cut');
    await expect(log).toContainText('traceroute to leaf02');
    await expect(initial).toContainText('leaf01 → spine01 (10.255.2.1) → leaf02 (10.255.1.2)');
    await expect(initial).toContainText('spine01, spine02');
    await expect(remaining).toHaveCount(0);
    await link.click();
    await expect(cable).toHaveAttribute('data-down', 'true');
    await expect(sim).toHaveAttribute('data-sessions', '14');
    await step('compare');
    await page.keyboard.press('Escape');
    await expect(sim).toHaveCount(0);
    await page.locator('#practiceOpen').click();
    await step('compare');
    await expect(initial).toContainText('spine01, spine02');
    await expect(input).toHaveValue('leaf draft');
    await probe.click();
    await step('repeat');
    await expect(guide).toContainText('idle');
    await expect(log).toContainText(/swp3 +idle/);
    await expect(log).toContainText(/swp4 +65200 +established/);
    await page.locator('#simTry button', {hasText: 'ping leaf02'}).click();
    await step('restore');
    await expect(guide).toContainText('spine02');
    await expect(guide).toContainText(zh ? '没有备用路径' : 'no backup');
    expect((await log.innerText()).match(/3 received/g)).toHaveLength(2);
    await trace.click();
    await step('restore');
    await expect(remaining).toContainText('leaf01 → spine02 (10.255.2.2) → leaf02 (10.255.1.2)');
    await expect(remaining).not.toContainText('spine01');
    await expect(paths).toContainText(zh ? '本次探测' : 'only the path this probe took');
    await link.press('Space');
    await step('done');
    await expect(trace).toHaveCount(0);
    await expect(initial).toContainText('spine01, spine02');
    await expect(remaining).toContainText(zh ? '路由表中的下一跳 · spine02' : 'Routing table next hops · spine02');
    await expect(guide).toContainText(zh ? '两条路径均已恢复' : 'Both paths are back');
    await expect(cable).toHaveAttribute('data-down', 'false');
    await expect(sim).toHaveAttribute('data-sessions', '16');
    await page.locator('#simFirstExit').click();
    await expect(start).toBeVisible();
    await start.click();
    await expect(paths).toHaveCount(0);
    await expect(input).toHaveValue('leaf draft');
    await expect(page.locator('#simDiscard')).toBeVisible();
    await page.locator('[data-sim-node="spine02"]').click();
    await expect(input).toHaveValue('spine draft');
    expect(errors).toEqual([]);
  });
}

for (const lang of ['en', 'zh']){
  test(`dual uplink drill distinguishes connectivity and redundancy in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab`);
    const zh = lang === 'zh';
    const drill = page.locator('#simUplinks'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const link = drill.locator('#simUplinkLink'), rows = drill.locator('tbody tr');
    const phase = (value: string) => expect(drill).toHaveAttribute('data-phase', value);
    const passed = zh ? '通' : 'passed';
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('leaf draft');
    await page.locator('[data-sim-node="spine02"]').click();
    await input.fill('spine draft');
    await page.locator('#simUplinkStart').click();
    await phase('baseline');
    await expect(input).toHaveValue('spine draft');
    await expect(rows.first().locator('td')).toHaveText(['established', 'established', 'spine01, spine02', passed]);
    await link.press('Enter');
    await phase('degraded');
    await expect(rows.nth(1).locator('td')).toHaveText(['idle', 'established', 'spine02', passed]);
    await drill.locator('#simUplinkPing').click();
    await expect(log).toContainText('3 received');
    await expect(input).toHaveValue('leaf draft');
    await link.click();
    await phase('outage');
    await expect(rows.nth(2).locator('td')).toHaveText(['idle', 'idle', zh ? '无路由' : 'No route', zh ? '不通' : 'failed']);
    await drill.locator('#simUplinkBgp').click();
    await expect(log).toContainText(/swp3 +idle/);
    await expect(log).toContainText(/swp4 +idle/);
    await drill.locator('#simUplinkRoute').click();
    await expect(log).toContainText(zh ? '没有路由 10.255.1.2/32' : 'no route 10.255.1.2/32');
    await drill.locator('#simUplinkPing').click();
    await expect(log).toContainText('ping: connect: Network is unreachable');
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await phase('outage');
    await expect(rows).toHaveCount(3);
    await link.click();
    await phase('reachable');
    await expect(rows.nth(3).locator('td')).toHaveText(['established', 'idle', 'spine01', passed]);
    await drill.locator('#simUplinkRoute').click();
    await expect(log).toContainText('ResolvedViaIntf');
    await link.click();
    await phase('done');
    await expect(rows).toHaveCount(5);
    await expect(rows.last().locator('td')).toHaveText(['established', 'established', 'spine01, spine02', passed]);
    await expect(link).toHaveCount(0);
    await expect(drill).toContainText(zh ? '重新具备冗余' : 'restored redundancy');
    await drill.locator('#simUplinkExit').click();
    await expect(page.locator('#simFirstStart')).toBeVisible();
    await expect(input).toHaveValue('leaf draft');
    await expect(page.locator('#simDiscard')).toBeVisible();
    await page.locator('[data-sim-node="spine02"]').click();
    await expect(input).toHaveValue('spine draft');
    expect(errors).toEqual([]);
  });
}

for (const lang of ['en', 'zh']){
  test(`uplink quiz keeps the live fabric and drill history separate in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab`), zh = lang === 'zh';
    const start = page.locator('#simQuizStart'), quiz = page.locator('#simUplinkQuiz');
    const input = page.locator('#simInput'), log = page.locator('#simOut'), history = page.locator('#simUplinks tbody');
    const result = quiz.locator('#simQuizResult'), submit = quiz.locator('#simQuizSubmit');
    const choice = (paths: number) => quiz.locator(`input[value="${paths}"]`);
    const paths = async () => ((await quiz.locator('#simQuizRoute').innerText()).match(/spine0[12]/g) ?? []).length;
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('unfinished command');
    await page.locator('#simUplinkStart').click();
    for (let i = 0; i < 4; i++){
      await expect(start).toHaveCount(0);
      await page.locator('#simUplinkLink').click();
    }
    const rows = await history.innerText(), output = await log.innerText();
    await start.press('Enter');
    await expect(quiz).toContainText(zh ? '独立示例' : 'separate example');
    await expect(quiz).toContainText('10.255.1.2/32');
    await expect(quiz.getByRole('radio')).toHaveCount(3);
    await expect(submit).toBeDisabled();
    const count = await paths(), wrong = (count + 1) % 3;
    const evidence = await quiz.locator('dl').innerText();
    expect(evidence.match(/established/g) ?? []).toHaveLength(count);
    await choice(count).check();
    await choice(wrong).check();
    await expect(result).toHaveCount(0);
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await expect(choice(wrong)).toBeChecked();
    expect(await quiz.locator('dl').innerText()).toBe(evidence);
    await submit.press('Enter');
    await expect(result).toHaveAttribute('data-correct', 'false');
    await expect(result).toContainText(zh ? '正确答案' : 'Correct answer');
    await expect(result).toContainText('BGP');
    await expect(choice(count)).toBeDisabled();
    await quiz.locator('#simQuizBack').click();
    expect(await history.innerText()).toBe(rows);
    await start.click();
    await expect(result).toHaveAttribute('data-correct', 'false');
    await quiz.locator('#simQuizNext').click();
    await expect(submit).toBeDisabled();
    await expect(result).toHaveCount(0);
    const next = await paths();
    expect(next).not.toBe(count);
    await choice(next).check();
    await submit.click();
    await expect(result).toHaveAttribute('data-correct', 'true');
    await expect(result).toContainText(/ping/i);
    await quiz.locator('#simQuizBack').click();
    expect(await history.innerText()).toBe(rows);
    await expect(page.locator('#sim')).toHaveAttribute('data-sessions', '16');
    await expect(page.locator('[data-link][data-down=true]')).toHaveCount(0);
    await expect(input).toHaveValue('unfinished command');
    await expect(page.locator('#simDiscard')).toBeVisible();
    expect(await log.innerText()).toBe(output);
    expect(errors).toEqual([]);
  });
}

for (const lang of ['en', 'zh']){
  test(`copy the verified uplink history without terminal or quiz state in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=dual-uplink&campaign=private${HALL}`);
    const zh = lang === 'zh';
    await page.evaluate(manual => {
      Object.defineProperty(navigator, 'clipboard', {value: manual ? undefined : {
        writeText: async (text: string) => sessionStorage.setItem('drillSummary', text),
      }});
    }, zh);
    const url = page.url(), input = page.locator('#simInput');
    const copy = page.locator('#simCopyUplink'), field = page.locator('#simUplinkDebriefText');
    const primary = page.locator('[data-link="leaf01:swp3"]'), other = page.locator('[data-link="leaf01:swp4"]');
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('private draft');
    for (const cable of [other, primary, other, primary]){
      await expect(copy).toHaveCount(0);
      await cable.press('Enter');
    }
    const rows = await page.locator('#simUplinks tr').evaluateAll(trs =>
      trs.map(tr => Array.from(tr.children, cell => cell.textContent).join(' | ')).join('\n'));
    await expect(copy).toBeVisible();
    await page.locator('#simQuizStart').click();
    await page.locator('#simUplinkQuiz input').first().check();
    await page.locator('#simQuizSubmit').click();
    const feedback = await page.locator('#simQuizResult').innerText();
    await copy.press('Enter');
    let summary: string;
    if (zh){
      await expect(field).toBeVisible();
      await field.click();
      summary = await field.inputValue();
      expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe(summary);
    } else {
      await expect(page.locator('#simUplinkDebrief')).toContainText('Debrief copied');
      await expect(field).toHaveCount(0);
      summary = await page.evaluate(() => sessionStorage.getItem('drillSummary')!);
    }
    expect(summary.split('\n\n')[1]).toBe(rows);
    expect(summary).toContain(zh ? '重新具备冗余' : 'restored redundancy');
    expect(summary.split('\n').at(-1)).toBe(new URL(`/?lang=${lang}&lab=dual-uplink`, url).href);
    expect(summary).not.toMatch(/private|campaign|layout|nv unset|swp1|quiz|小测|正确答案|Correct answer/i);
    expect(await page.locator('#simQuizResult').innerText()).toBe(feedback);
    expect(page.url()).toBe(url);
    await expect(input).toHaveValue('private draft');
    await expect(page.locator('#simDiscard')).toBeVisible();
    await page.locator('#simQuizBack').click();
    await primary.press('Enter');
    await expect(page.locator('#simUplinkDebrief, #simUplinkDebriefText')).toHaveCount(0);
    await expect(page.locator('#simCopyGuide')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

for (const lang of ['en', 'zh']){
  test(`blocked dual uplink drill isolates cable and far-side BGP faults in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab`);
    const zh = lang === 'zh', input = page.locator('#simInput'), log = page.locator('#simOut');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const cable = page.locator('[data-link="leaf01:swp3"]'), drill = page.locator('#simUplinks');
    await cable.press('Enter');
    await page.locator('[data-sim-node="leaf02"]').click();
    await send('nv unset vrf default router bgp neighbor swp4');
    await send('nv config apply');
    await input.fill('leaf draft');
    await page.locator('#simUplinkStart').click();

    const issues = drill.locator('#simGuideIssues li');
    await expect(drill).toHaveAttribute('data-phase', 'blocked');
    await expect(issues).toHaveCount(3);
    const cut = issues.filter({hasText: 'leaf01 swp3 ↔ spine01 swp1'});
    await expect(cut).toContainText(zh ? '已断开' : 'disconnected');
    await cut.locator('button').press('Enter');
    await expect(log).toContainText(/nv show interface swp3 link[\s\S]*oper-status +down/);
    await expect(cable).toHaveAttribute('data-down', 'true');
    await page.locator('#simUplinkLink').click();
    await expect(issues).toHaveCount(2);
    await expect(cut).toHaveCount(0);
    await expect(issues).toContainText(['leaf02 swp4 ↔ spine02 swp2', zh ? '缺少下一跳 spine02' : 'do not include spine02']);
    await page.locator('#simUplinkRoute').click();
    await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.1.2/32');
    await page.locator('#simUplinkPing').click();
    await expect(log).toContainText('3 received');
    await expect(drill).toHaveAttribute('data-phase', 'blocked');

    await issues.locator('button').filter({hasText: 'spine02'}).click();
    await expect(log).toContainText(/neighbor swp2[\s\S]*Waiting for peer/);
    await issues.locator('button').filter({hasText: 'leaf02'}).click();
    await expect(log).toContainText(zh ? 'swp4 上没有配置 BGP 邻居' : 'no BGP neighbor is configured on swp4');
    await expect(input).toHaveValue('leaf draft');
    await send('nv set vrf default router bgp neighbor swp4 remote-as external');
    await expect(issues).toHaveCount(2);
    await send('nv config apply');
    await expect(drill).toHaveAttribute('data-phase', 'baseline');
    await expect(issues).toHaveCount(0);
    await page.locator('#simUplinkLink').click();
    await expect(drill).toHaveAttribute('data-phase', 'degraded');
    await expect(issues).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test(`copy the verified ECMP repair and withdraw it if a path drops in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=ecmp&campaign=private${HALL}`);
    const zh = lang === 'zh';
    await page.evaluate(manual => {
      Object.defineProperty(navigator, 'clipboard', {value: manual ? undefined : {
        writeText: async (text: string) => sessionStorage.setItem('ecmpSummary', text),
      }});
    }, zh);
    const copy = page.locator('#simCopyEcmp'), field = page.locator('#simEcmpDebriefText');
    const input = page.locator('#simInput'), cable = page.locator('[data-link="leaf01:swp3"]');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    await page.locator('[data-sim-node="spine02"]').click();
    await send('nv set router bgp autonomous-system 65200');
    await page.locator('#simPreviewSessions').click();
    await expect(copy).toHaveCount(0);
    await send('nv config apply');
    await expect(copy).toBeVisible();
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await send('nv set router bgp autonomous-system 65399');
    await input.fill('private draft');
    await page.locator('#simPreviewSessions').click();
    // Closing the lab removes ?lab from the hall URL. Copying must preserve the resumed URL.
    const source = page.url();
    expect(new URL(source).hash).toBe(HALL);
    const rows = await page.locator('#simEcmp tr').evaluateAll(trs =>
      trs.map(tr => Array.from(tr.children, cell => cell.textContent).join(' | ')).join('\n'));
    await copy.press('Enter');
    let summary: string;
    if (zh){
      await expect(field).toBeVisible();
      await field.click();
      summary = await field.inputValue();
      expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(summary);
    } else {
      await expect(page.locator('#simEcmpDebrief')).toContainText('Debrief copied');
      await expect(field).toHaveCount(0);
      summary = await page.evaluate(() => sessionStorage.getItem('ecmpSummary')!);
    }
    expect(summary.split('\n\n')[1]).toBe(rows);
    expect(summary).toContain('spine02 | 65200 | 65210 | 65200');
    expect(summary.split('\n').at(-1)).toBe(new URL(`/?lang=${lang}&lab=ecmp`, source).href);
    expect(summary).not.toMatch(/private|campaign|layout|65399|nv set|nv config/);
    expect(page.url()).toBe(source);
    await expect(input).toHaveValue('private draft');
    await expect(page.locator('#simDiscard')).toBeVisible();
    await cable.press('Enter');
    await expect(page.locator('#simEcmpDebrief, #simEcmpDebriefText')).toHaveCount(0);
    await expect(page.locator('#simCopyGuide')).toBeVisible();
    await cable.press('Enter');
    await expect(copy).toBeVisible();
    await expect(field).toHaveCount(0);
    await send('nv config apply');
    await expect(copy).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test(`ECMP repair preview isolates staged edits and tracks cable changes in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=ecmp`);
    const source = page.url(), input = page.locator('#simInput'), log = page.locator('#simOut');
    const select = (node: string) => page.locator(`[data-sim-node="${node}"]`).click();
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const toggle = page.locator('#simPreviewSessions'), table = page.locator('#simConnectivity');
    const cells = (row: number) => table.locator('tbody tr').nth(row).locator('td');
    const grade = page.locator('#simEcmp'), cable = page.locator('[data-link="leaf01:swp3"]');
    const ok = zh ? '通' : 'passed', met = zh ? '满足' : 'Met', unmet = zh ? '未满足' : 'Unmet';

    await select('leaf01');
    await send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected');
    await input.fill('leaf draft');
    await select('spine02');
    await send('nv set router bgp autonomous-system 65200');
    await input.fill('spine draft');
    const before = await log.innerText();
    await expect(toggle).toHaveText(zh ? '预览 ECMP 修复' : 'Preview ECMP repair');
    await toggle.press('Enter');
    await expect(cells(0)).toHaveText(['2', '2']);
    await expect(cells(1)).toHaveText(['spine01', 'spine01, spine02']);
    await expect(cells(2)).toHaveText([ok, ok]);
    await expect(cells(3)).toHaveText(['3/4', '4/4']);
    await expect(cells(4)).toHaveText([unmet, met]);
    await expect(table.locator('[data-local-as="spine02"] td')).toHaveText(['65210', '65200']);
    await expect(grade).toHaveAttribute('data-complete', 'false');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
    await expect(input).toHaveValue('spine draft');
    expect(await log.innerText()).toBe(before);
    expect(page.url()).toBe(source);

    await cable.press('Enter');
    await expect(cells(1)).toHaveText(['spine02', 'spine02']);
    await expect(cells(4)).toHaveText([unmet, unmet]);
    await cable.press('Enter');
    await expect(cells(4)).toHaveText([unmet, met]);
    await page.locator('.sim-pending button').filter({hasText: 'nv config apply'}).click();
    await expect(table).toHaveCount(0);
    await expect(grade).toHaveAttribute('data-complete', 'true');
    await expect(input).toHaveValue('spine draft');

    await select('leaf01');
    await expect(input).toHaveValue('leaf draft');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(cells(2)).toHaveText([ok, zh ? '不通' : 'failed']);
    await expect(cells(4)).toHaveText([met, unmet]);
    await expect(grade).toHaveAttribute('data-complete', 'true');
    await page.locator('#simDiscard').click();
    await expect(table).toHaveCount(0);
    await expect(input).toHaveValue('leaf draft');
    expect(errors).toEqual([]);
  });

  test(`ECMP repair compares the live route with a fresh baseline and shares only the fault in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=ecmp` + (zh ? '&campaign=private' + HALL : ''));
    const source = page.url(), link = new URL(`/?lang=${lang}&lab=ecmp`, source).href;
    if (!zh) expect(source).toBe(link);
    const repair = page.locator('#simEcmp'), rows = repair.locator('tbody tr');
    const input = page.locator('#simInput'), log = page.locator('#simOut');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const complete = (value: boolean) => expect(repair).toHaveAttribute('data-complete', String(value));
    const start = ['2', 'spine01', zh ? '通' : 'passed'];
    const fixed = ['2', 'spine01, spine02', zh ? '通' : 'passed'];
    const title = zh ? '恢复 ECMP 双路径' : 'Restore both ECMP paths';
    await expect(page.locator('#simMode')).toHaveValue('ecmp');
    await expect(page.locator('#simShare')).toContainText(title);
    await expect(page.locator('#simFirst, #simUplinks, #simChecks, #simCaseId')).toHaveCount(0);
    await complete(false);
    await expect(rows.first().locator('td')).toHaveText(start);
    await expect(rows.last().locator('td')).toHaveText(start);
    await input.fill('private draft');
    await page.locator('#simUplinkRoute').click();
    await expect(log).toContainText(/swp3 +1 +iA/);
    await expect(log).not.toContainText(/swp4 +1 +iA/);
    await expect(input).toHaveValue('private draft');
    await page.locator('#simEcmpHint summary').click();
    await expect(page.locator('#simEcmpHint code')).toHaveText('nv set router bgp autonomous-system 65200');
    await page.locator('#simEcmpHint button').press('Enter');
    await expect(log).toContainText(/autonomous-system +65210 +65210/);
    await send('nv set router bgp autonomous-system 65200');
    await complete(false);
    await expect(rows.last().locator('td')).toHaveText(start);
    await send('nv config apply');
    await complete(true);
    await expect(rows.first().locator('td')).toHaveText(start);
    await expect(rows.last().locator('td')).toHaveText(fixed);
    await expect(page.locator('#simGuideIssues, #simEcmpHint')).toHaveCount(0);
    await page.locator('#simUplinkRoute').click();
    await expect(log).toContainText(/swp4 +1 +iA/);
    await expect(input).toHaveValue('private draft');

    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
    await page.locator('#simCopyGuide').click();
    await expect(page.locator('#simGuideUrl')).toHaveValue(link);
    expect(page.url()).toBe(source);
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await complete(true);
    await expect(rows.first().locator('td')).toHaveText(start);
    await expect(rows.last().locator('td')).toHaveText(fixed);
    await expect(input).toHaveValue('private draft');
    await page.goto(link);
    await complete(false);
    await expect(rows.last().locator('td')).toHaveText(start);
    await expect(input).toHaveValue('');
    await expect(log).not.toContainText('nv config apply');
    expect(page.url()).toBe(link);
    expect(errors).toEqual([]);
  });

  test(`compare two learned BGP paths with one installed next hop in ${lang}`, async ({page}) => {
    const zh = lang === 'zh', guide = zh ? 'first-checks' : 'dual-uplink';
    const errors = await openApp(page, `/?lang=${lang}&lab=${guide}`);
    const input = page.locator('#simInput'), log = page.locator('#simOut');
    const issues = page.locator('#simGuideIssues'), ecmp = issues.locator('#simGuideEcmp');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    await input.fill('leaf draft');
    await page.locator('[data-sim-node="spine02"]').click();
    await send('nv set router bgp autonomous-system 65210');
    await expect(issues).toHaveCount(0);
    await send('nv config apply');
    await expect(issues).toContainText(zh ? 'AS 路径完全相同' : 'identical AS paths');
    await expect(ecmp).toContainText(zh ? 'Router ID 较小的 spine01' : 'spine01 for its lower router ID');
    await expect(ecmp.locator('dt b')).toHaveText([
      'spine01 · swp3 · ' + (zh ? '最佳，已安装' : 'Best, installed'),
      'spine02 · swp4 · ' + (zh ? '仅在 BGP 表中' : 'BGP only'),
    ]);
    await expect(ecmp.locator('dd')).toContainText(['65200 65102', '65210 65102']);
    await expect(ecmp).toContainText(zh ? '规划值 65200' : 'planned 65200');
    await send('nv set router bgp autonomous-system 65200');
    await input.fill('spine draft');
    await issues.getByRole('button', {name: zh ? '查 leaf01 的 BGP 路由 · 10.255.1.2/32' : 'BGP on leaf01 · 10.255.1.2/32'}).press('Enter');
    await expect(input).toHaveValue('leaf draft');
    await expect(log).toContainText(/path-count +2\s+multipath-count +1/);
    await page.locator('#simUplinkRoute').click();
    await expect(log).toContainText(/swp3 +1 +iA/);
    await expect(log).not.toContainText(/swp4 +1 +iA/);
    await page.locator('#simUplinkPing').click();
    await expect(log).toContainText('3 received');
    await expect(ecmp).toBeVisible();
    for (const spine of ['spine01', 'spine02']){
      await ecmp.getByRole('button', {name: zh ? `查看 ${spine} 的 AS 号` : `Check AS on ${spine}`}).click();
      await expect(log).toContainText(spine === 'spine01' ? /autonomous-system +65200 +65200/ : /autonomous-system +65210 +65210/);
    }
    await expect(input).toHaveValue('spine draft');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(1);
    await send('nv config apply');
    await expect(issues).toHaveCount(0);
    if (zh) await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'neighbors');
    else await expect(page.locator('#simUplinks')).toHaveAttribute('data-phase', 'baseline');
    await page.locator('[data-sim-node="leaf01"]').click();
    await expect(input).toHaveValue('leaf draft');
    await send('nv show vrf default router rib ipv4 route 10.255.1.2/32');
    await expect(log).toContainText(/swp4 +1 +iA/);
    expect(errors).toEqual([]);
  });

  test(`trace a rejected AS path through both spines in ${lang}`, async ({page}) => {
    const zh = lang === 'zh', guide = zh ? 'dual-uplink' : 'first-checks';
    const errors = await openApp(page, `/?lang=${lang}&lab=${guide}`);
    const sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const paths = page.locator('#simGuidePaths');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const select = (node: string) => page.locator(`[data-sim-node="${node}"]`).click();
    await select('spine02');
    await input.fill('spine draft');
    await select('leaf02');
    await send('nv set router bgp autonomous-system 65101');
    await expect(paths).toHaveCount(0);
    await send('nv config apply');
    await expect(sim).toHaveAttribute('data-sessions', '16');
    await expect(paths).toContainText(zh ? '发往 leaf01 的候选 AS 路径' : 'Candidate AS paths to leaf01');
    await expect(paths).toContainText(zh ? '自身 AS 号 65101' : 'own AS number 65101');
    const rejected = zh ? '65200 65101 · 拒收' : '65200 65101 · Rejected';
    await expect(paths.locator('dd')).toHaveText([rejected, rejected, zh ? '65101 · 规划值 65102' : '65101 · planned 65102', '65101']);
    await send('nv set router bgp autonomous-system 65102');
    await input.fill('leaf draft');
    for (const spine of ['spine01', 'spine02']){
      const name = zh ? `查 ${spine} 的 BGP 路由 · 10.255.1.2/32` : `BGP on ${spine} · 10.255.1.2/32`;
      await paths.getByRole('button', {name}).press('Enter');
      await expect(sim).toHaveAttribute('data-node', spine);
      await expect(log).toContainText('nv show vrf default router bgp address-family ipv4-unicast route 10.255.1.2/32');
      await expect(log).toContainText(/advertised-to[\s\S]*leaf03[\s\S]*leaf04/);
      expect((await log.innerText()).split('advertised-to').at(-1)).not.toMatch(/leaf0[12]/);
    }
    await expect(input).toHaveValue('spine draft');
    for (const leaf of ['leaf01', 'leaf02']){
      await paths.getByRole('button', {name: zh ? `查看 ${leaf} 的 AS 号` : `Check AS on ${leaf}`}).click();
      await expect(sim).toHaveAttribute('data-node', leaf);
      await expect(log).toContainText(/autonomous-system +65101 +65101/);
    }
    await expect(input).toHaveValue('leaf draft');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(1);
    await send('nv config apply');
    await expect(page.locator('#simGuideIssues, #simGuidePaths')).toHaveCount(0);
    if (zh) await expect(page.locator('#simUplinks')).toHaveAttribute('data-phase', 'baseline');
    else await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'neighbors');
    expect(errors).toEqual([]);
  });

  test(`dual uplink drill checks the originating loopback before redistribution in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=dual-uplink`);
    const zh = lang === 'zh', input = page.locator('#simInput'), log = page.locator('#simOut');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const drill = page.locator('#simUplinks'), issues = drill.locator('#simGuideIssues');
    const address = 'interface lo ip address 10.255.1.2/32';
    const redistribute = 'vrf default router bgp address-family ipv4-unicast redistribute connected';
    const missing = zh ? '环回接口缺少 10.255.1.2/32' : 'loopback on leaf02 is missing 10.255.1.2/32';
    const loopback = issues.getByRole('button', {name: zh ? '查看 leaf02 的环回地址' : 'Check loopback on leaf02'});
    const bgp = issues.getByRole('button', {name: zh ? '查 leaf02 的 BGP 路由 · 10.255.1.2/32' : 'BGP on leaf02 · 10.255.1.2/32'});
    await page.locator('[data-sim-node="leaf02"]').click();
    await send('nv unset ' + address);
    await send('nv unset ' + redistribute);
    await expect(issues).toHaveCount(0);
    await send('nv config apply');
    await expect(drill).toHaveAttribute('data-phase', 'blocked');
    await expect(issues).toContainText(missing);
    await send('nv set ' + address);
    await input.fill('leaf02 draft');
    await page.locator('#simUplinkRoute').click();
    await loopback.press('Enter');
    await expect(page.locator('#sim')).toHaveAttribute('data-node', 'leaf02');
    await expect(log).toContainText(/nv show interface lo ip address\s+-+\s+127\.0\.0\.1\/8/);
    await expect(input).toHaveValue('leaf02 draft');
    await expect(issues).toContainText(missing);
    await send('nv config apply');
    await expect(issues).toContainText(zh ? '请检查直连路由重分发' : 'Check connected route redistribution');
    await loopback.click();
    await expect(log).toContainText(/10\.255\.1\.2\/32\s+127\.0\.0\.1\/8/);
    await bgp.click();
    await expect(log).toContainText('nv show vrf default router bgp address-family ipv4-unicast route 10.255.1.2/32');
    await expect(log).toContainText(zh ? '没有路由 10.255.1.2/32' : 'no route 10.255.1.2/32');
    await send('nv set ' + redistribute);
    await expect(bgp).toBeVisible();
    await send('nv config apply');
    await expect(issues).toHaveCount(0);
    await expect(drill).toHaveAttribute('data-phase', 'baseline');
    expect(errors).toEqual([]);
  });

  test(`first checks inspect the return route without applying staged changes in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=first-checks`);
    const zh = lang === 'zh', input = page.locator('#simInput'), log = page.locator('#simOut');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const guide = page.locator('#simFirst'), issues = guide.locator('#simGuideIssues');
    const redistribute = 'vrf default router bgp address-family ipv4-unicast redistribute connected';
    await send('nv unset ' + redistribute);
    await expect(issues).toHaveCount(0);
    await send('nv config apply');
    await expect(guide).toHaveAttribute('data-step', 'blocked');
    await expect(issues).toContainText(zh ? '去程有两个下一跳' : 'Both next hops are present');
    await send('nv set ' + redistribute);
    await input.fill('origin draft');
    await page.locator('[data-sim-node="leaf02"]').click();
    await send('nv unset interface swp1');
    await input.fill('destination draft');
    await page.locator('#simUplinkBgp').click();
    await expect(input).toHaveValue('origin draft');
    await issues.getByRole('button', {name: zh ? '查 leaf02 的回程路由 · 10.255.1.1/32' : 'Return route on leaf02 · 10.255.1.1/32'}).press('Enter');
    await expect(page.locator('#sim')).toHaveAttribute('data-node', 'leaf02');
    await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.1.1/32');
    await expect(log).toContainText(zh ? '没有路由 10.255.1.1/32' : 'no route 10.255.1.1/32');
    await expect(input).toHaveValue('destination draft');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
    await expect(guide).toHaveAttribute('data-step', 'blocked');
    await issues.getByRole('button', {name: zh ? '查看 leaf01 的环回地址' : 'Check loopback on leaf01'}).click();
    await expect(log).toContainText(/10\.255\.1\.1\/32\s+127\.0\.0\.1\/8/);
    await issues.getByRole('button', {name: zh ? '查 leaf01 的 BGP 路由 · 10.255.1.1/32' : 'BGP on leaf01 · 10.255.1.1/32'}).click();
    await expect(log).toContainText('nv show vrf default router bgp address-family ipv4-unicast route 10.255.1.1/32');
    await expect(log).toContainText(zh ? '没有路由 10.255.1.1/32' : 'no route 10.255.1.1/32');
    await expect(input).toHaveValue('origin draft');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
    await send('nv config apply');
    await expect(guide).toHaveAttribute('data-step', 'neighbors');
    await expect(issues).toHaveCount(0);
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(1);
    await page.locator('#simFirstProbe').click();
    await expect(guide).toHaveAttribute('data-step', 'ping');
    expect(errors).toEqual([]);
  });
}

test('dual uplink drill follows topology changes and leaves manual cuts in place on exit', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab');
  const start = page.locator('#simUplinkStart'), drill = page.locator('#simUplinks');
  const primary = page.locator('[data-link="leaf01:swp3"]'), other = page.locator('[data-link="leaf01:swp4"]');
  const phase = (value: string) => expect(drill).toHaveAttribute('data-phase', value);
  await other.press('Enter');
  await start.click();
  await phase('blocked');
  await expect(other).toHaveAttribute('data-down', 'true');
  await page.locator('#simUplinkLink').click();
  await phase('baseline');
  await other.press('Enter');
  await phase('degraded');
  await primary.press('Enter');
  await phase('outage');
  await page.locator('#simReconnect').click();
  await phase('baseline');
  await expect(drill.locator('tbody tr')).toHaveCount(1);
  await primary.press('Enter');
  await phase('degraded');
  await page.locator('#simUplinkExit').click();
  await expect(primary).toHaveAttribute('data-down', 'true');
  await start.click();
  await phase('blocked');
  await page.locator('#simRestart').click();
  await expect(drill).toHaveCount(0);
  await start.click();
  await phase('baseline');
  await page.locator('#simMode').selectOption('route-challenge');
  await expect(page.locator('#simUplinks, #simUplinkStart')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const lang of ['en', 'zh']){
  test(`first checks summary distinguishes a single observed trace from a skipped one in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=first-checks&campaign=private${HALL}`);
    const zh = lang === 'zh';
    await page.evaluate(manual => {
      Object.defineProperty(navigator, 'clipboard', {value: manual ? undefined : {
        writeText: async (text: string) => sessionStorage.setItem('firstSummary', text),
      }});
    }, zh);
    const copy = page.locator('#simCopyFirst'), field = page.locator('#simFirstDebriefText');
    const probe = page.locator('#simFirstProbe'), input = page.locator('#simInput');
    const url = page.url();
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('private draft');
    for (const trace of [!zh, zh]){
      await probe.click();
      await probe.click();
      if (trace) await page.locator('#simFirstTrace').click();
      await expect(copy).toHaveCount(0);
      await page.locator('#simFirstLink').click();
    }
    await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'done');
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    const output = await page.locator('#simOut').innerText();
    await copy.press('Enter');
    let summary: string;
    if (zh){
      await expect(field).toBeVisible();
      await field.click();
      summary = await field.inputValue();
      expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe(summary);
    } else {
      await expect(page.locator('#simFirstDebrief')).toContainText('Debrief copied');
      summary = await page.evaluate(() => sessionStorage.getItem('firstSummary')!);
    }
    const [, before, after, recovery] = summary.split('\n\n');
    expect(before).toContain('BGP swp3 established | BGP swp4 established');
    expect(after).toContain('BGP swp3 idle | BGP swp4 established');
    expect(zh ? before : after).toContain(zh ? 'traceroute · 已跳过' : 'traceroute · Skipped');
    expect(zh ? before : after).not.toMatch(/spine|10\.255/);
    const trace = zh ? after : before;
    expect(trace).toContain(await page.locator('#simFirstPaths dd').first().innerText());
    expect(trace).toContain(await page.locator('#simFirstPaths dd').last().innerText());
    expect(recovery).toContain(zh ? '自动检查' : 'automatic check');
    expect(summary.split('\n').at(-1)).toBe(new URL(`/?lang=${lang}&lab=first-checks`, url).href);
    expect(summary).not.toMatch(/private|campaign|layout|nv unset|swp1|icmp_seq|draft/);
    await expect(input).toHaveValue('private draft');
    await expect(page.locator('#simDiscard')).toBeVisible();
    expect(await page.locator('#simOut').innerText()).toBe(output);
    await page.locator('[data-link="leaf01:swp3"]').press('Enter');
    await expect(page.locator('#simFirstDebrief, #simFirstDebriefText')).toHaveCount(0);
    await expect(page.locator('#simCopyGuide')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

for (const lang of ['en', 'zh']){
  test(`continue from first checks to the dual uplink drill in place in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=first-checks`);
    const zh = lang === 'zh', source = page.url();
    const target = new URL(`/?lang=${lang}&lab=dual-uplink`, source).href;
    const next = page.locator('#simFirstNext'), drill = page.locator('#simUplinks');
    const input = page.locator('#simInput'), log = page.locator('#simOut');
    const copy = page.locator('#simCopyGuide'), manual = page.locator('#simGuideUrl');
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
    for (let round = 0; round < 2; round++){
      await expect(next).toHaveCount(0);
      await page.locator('#simFirstProbe').click();
      await page.locator('#simFirstProbe').click();
      if (zh) await page.locator('#simFirstTrace').click();
      await expect(next).toHaveCount(0);
      await page.locator('#simFirstLink').click();
    }
    await expect(next).toHaveAccessibleName(zh ? '开始双上联中断练习' : 'Start dual uplink outage drill');
    await expect(page.locator('#simFirstExit')).toBeVisible();
    await expect(page.locator('#simFirstDebrief')).toBeVisible();

    // Leave a separate cable disconnected and a different pending edit on each switch.
    const other = page.locator('[data-link="leaf03:swp3"]');
    await other.press('Enter');
    await input.fill('nv unset interface swp1');
    await input.press('Enter');
    await input.fill('leaf draft');
    const leafLog = await log.innerText();
    await page.locator('[data-sim-node="spine02"]').click();
    const command = 'nv set router bgp autonomous-system 65201';
    await input.fill(command);
    await input.press('Enter');
    await input.fill('spine draft');
    await input.press('ArrowUp');
    const spineLog = await log.innerText();
    await copy.click();
    await expect(manual).toHaveValue(source);

    await next.press('Enter');
    await expect(drill).toHaveAttribute('data-phase', 'baseline');
    await expect(drill.locator('tbody td')).toHaveText(['established', 'established', 'spine01, spine02', zh ? '通' : 'passed']);
    await expect(page.locator('#simFirst, #simFirstDebrief, #simGuideUrl, #simUplinkDebrief')).toHaveCount(0);
    expect(page.url()).toBe(target);
    await copy.click();
    await expect(manual).toHaveValue(target);
    await expect(other).toHaveAttribute('data-down', 'true');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
    await expect(page.locator('#sim')).toHaveAttribute('data-node', 'spine02');
    expect(await log.innerText()).toBe(spineLog);
    await expect(input).toHaveValue(command);
    await input.press('ArrowDown');
    await expect(input).toHaveValue('spine draft');
    await page.locator('[data-sim-node="leaf01"]').click();
    expect(await log.innerText()).toBe(leafLog);
    await expect(input).toHaveValue('leaf draft');
    await input.press('ArrowUp');
    await expect(input).toHaveValue('nv unset interface swp1');
    await input.press('ArrowDown');
    await page.locator('#simUplinkLink').click();
    await page.locator('#simClose').click();
    await page.locator('#practiceOpen').click();
    await expect(drill).toHaveAttribute('data-phase', 'degraded');
    await expect(input).toHaveValue('leaf draft');
    expect(errors).toEqual([]);
  });
}

test('the six first checks still finish without traceroute', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab');
  await page.locator('#simFirstStart').click();
  for (let round = 0; round < 2; round++){
    await page.locator('#simFirstProbe').click();
    await page.locator('#simFirstProbe').click();
    await page.locator('#simFirstLink').click();
  }
  await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'done');
  await expect(page.locator('#simFirstPaths')).toHaveCount(0);
  await expect(page.locator('#simOut')).not.toContainText('traceroute to');
  expect(errors).toEqual([]);
});

test('first checks accept terminal commands and reject unrelated probes or premature reconnection', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab');
  const input = page.locator('#simInput'), guide = page.locator('#simFirst');
  const step = (name: string) => expect(guide).toHaveAttribute('data-step', name);
  const run = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const primary = page.locator('[data-link="leaf01:swp3"]'), other = page.locator('[data-link="leaf01:swp4"]');
  await other.press('Enter');
  await page.locator('#simFirstStart').click();
  await step('blocked');
  await expect(other).toHaveAttribute('data-down', 'true');
  await page.locator('#simReconnect').click();
  await step('neighbors');
  await run('ping leaf02');
  await step('neighbors');
  await run('nv show vrf default router bgp neighbor');
  await step('ping');
  await run('ping spine02');
  await step('ping');
  await run('ping leaf02');
  await step('cut');
  await primary.press('Enter');
  await step('compare');
  await run('nv show vrf default router bgp neighbor');
  await step('repeat');
  await run('traceroute 10.255.1.2');
  await step('repeat');
  await expect(guide.locator('[data-phase="after"]')).toContainText('spine02');
  await expect(guide.locator('[data-phase="before"]')).toHaveCount(0);
  await primary.press('Enter');
  await step('cut');
  await expect(guide.locator('#simFirstPaths')).toHaveCount(0);
  await primary.press('Enter');
  await step('compare');
  await page.locator('#simFirstExit').click();
  await expect(primary).toHaveAttribute('data-down', 'true');
  await page.locator('#simFirstStart').click();
  await step('blocked');
  await page.locator('#simFirstLink').click();
  await step('neighbors');
  await page.locator('#simRestart').click();
  await expect(guide).toHaveCount(0);
  await page.locator('#simFirstStart').click();
  await page.locator('#simMode').selectOption('route-challenge');
  await expect(page.locator('#simFirstStart, #simFirst, #simUplinkStart')).toHaveCount(0);
  await page.locator('#simMode').selectOption('ready');
  await expect(guide).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('practice lab: inspection commands answer from the fabric, and a cut link shows in the neighbors', async ({page}) => {
  const errors = await openApp(page, `/?lang=en${HALL}`);
  await openMode(page, 'design');
  await expect(page.locator('#sim')).toHaveCount(0);
  await page.locator('#simOpen').click();
  const sim = page.locator('#sim'), log = page.locator('#simOut'), input = page.locator('#simInput');
  await expect(sim).toBeVisible();
  await expect(page.locator('#simTitle')).toHaveText('Practice lab: datahall-gb300-plane1');
  // Four leaves, two spines and two hosts; every leaf–spine link carries a session at both ends
  await expect(page.locator('[data-sim-node]')).toHaveCount(8);
  await expect(page.locator('[data-link]')).toHaveCount(16);
  await expect(sim).toHaveAttribute('data-sessions', '16');
  await expect(page.locator('#simFirstStart, #simFirst, #simUplinkStart')).toHaveCount(0);
  await expect(sim).toHaveAttribute('data-node', 'leaf01');
  await expect(page.locator('#simPrompt')).toHaveText('cumulus@leaf01:mgmt:~$');
  await expect(log).toContainText('Connected to leaf01');

  await input.fill('nv show vrf default router bgp neighbor');
  await input.press('Enter');
  await expect(log).toContainText(/swp3 +65200 +established/);
  // Tab completes a shortened keyword, and the up arrow brings a command back
  await input.fill('nv sh');
  await input.press('Tab');
  await expect(input).toHaveValue('nv show ');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('nv show vrf default router bgp neighbor');
  await input.fill('nv set interface swp9');
  await input.press('Enter');
  await expect(log).toContainText('use the ports, addresses and command forms');
  await page.locator('#simTry button', {hasText: 'ping leaf02'}).click();
  await expect(log).toContainText('3 packets transmitted, 3 received, 0% packet loss');

  // Disconnect leaf01's first uplink from the keyboard: one link, two sessions
  const uplink = page.locator('[data-link="leaf01:swp3"]');
  await uplink.focus();
  await page.keyboard.press('Enter');
  await expect(uplink).toHaveAttribute('data-down', 'true');
  await expect(sim).toHaveAttribute('data-sessions', '14');
  await expect(page.locator('#simCut')).toHaveText('1 link disconnected.');
  await input.fill('nv show vrf default router bgp neighbor');
  await input.press('Enter');
  await expect(log).toContainText(/swp3 +idle/);

  // Each device keeps its own terminal
  await page.locator('[data-sim-node="r04c01n1"]').click();
  await expect(sim).toHaveAttribute('data-node', 'r04c01n1');
  await expect(page.locator('#simPrompt')).toHaveText('ubuntu@r04c01n1:~$');
  await expect(log).not.toContainText('swp3');
  await expect(input).toBeFocused();
  await input.fill('ip route');
  await input.press('Enter');
  await expect(log).toContainText('10.255.0.0/16 via 10.1.0.0 dev eth1 proto static metric 101');
  await page.locator('[data-sim-node="leaf01"]').click();
  await expect(log).toContainText(/swp3 +idle/);

  await page.locator('#simReconnect').click();
  await expect(sim).toHaveAttribute('data-sessions', '16');
  await expect(page.locator('#simReconnect')).toBeDisabled();

  // Closing keeps the session and leaves the hall alone; Restart clears it
  await page.keyboard.press('Escape');
  await expect(page.locator('#sim')).toHaveCount(0);
  expect(page.url()).toContain('@f:1_rail_sx');
  await page.locator('#simOpen').click();
  await expect(log).toContainText(/swp3 +idle/);
  await page.locator('#simRestart').click();
  await expect(log).toContainText('Connected to leaf01');
  await expect(log).not.toContainText('swp3');
  // Custom planes can have the same switch names as the starter.
  await page.locator('#simMode').selectOption('challenge');
  await expect(page.locator('#simProbe')).toBeVisible();
  await expect(page.locator('#simShare, #simCopyCase')).toHaveCount(0);
  await page.locator('#simHints > button').click();
  await expect(page.locator('#simHintSteps')).toContainText(await sim.getAttribute('data-node') as string);
  expect(errors).toEqual([]);
});

test('practice lab in Chinese keeps device output in English and its own messages translated', async ({page}) => {
  const errors = await openApp(page, `/?lang=zh${HALL}`);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  await expect(page.locator('#simTitle')).toHaveText('练习环境：datahall-gb300-plane1');
  const input = page.locator('#simInput'), log = page.locator('#simOut');
  await input.fill('nv show interface');
  await input.press('Enter');
  await expect(log).toContainText('Admin Status');
  await input.fill('vtysh');
  await input.press('Enter');
  await expect(log).toContainText('练习环境：这里不支持“vtysh”');
  expect(errors).toEqual([]);
});

test('practice lab opens from the header and from ?lab without a Spectrum-X hall', async ({page}) => {
  const errors = await openApp(page);
  await page.locator('#practiceOpen').click();
  const sim = page.locator('#sim');
  await expect(sim).toHaveAttribute('data-starter', 'true');
  await expect(sim).toHaveAttribute('data-sessions', '16');
  await expect(sim).toContainText('This is the reference plan for two GB300 racks.');
  await page.locator('#simInput').fill('hostname');
  await page.locator('#simInput').press('Enter');
  await expect(page.locator('#simOut')).toContainText('leaf01');
  await page.locator('#simClose').click();
  await expect(sim).toHaveCount(0);

  // The link form: open on load, and gone from the address once closed, with the hall untouched
  await page.goto('/?lang=en&lab');
  await expect(page.locator('#sim')).toBeVisible();
  // The dialog can open before the 3D scene is up; the hall's link is written once it is
  await page.waitForFunction(() => !!window.__datahall && location.hash.startsWith('#layout='));
  const hash = new URL(page.url()).hash;
  await page.keyboard.press('Escape');
  await expect(page.locator('#sim')).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('?lang=en');
  expect(new URL(page.url()).hash).toBe(hash);
  expect(hash).toContain('gb200:4.3');
  expect(errors).toEqual([]);
});

test('practice lab repairs a neighbor after apply, verifies the link and restarts cleanly', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab');
  const input = page.locator('#simInput'), log = page.locator('#simOut'), goal = page.locator('#simGoal');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await page.locator('#simMode').selectOption('repair');
  await expect(page.locator('#sim')).toHaveAttribute('data-sessions', '14');
  await expect(goal).toContainText('缺少 BGP 邻居');
  await page.locator('#sim details summary').click();
  const answer = await page.locator('#sim details code').innerText();
  await send(answer);
  await expect(page.locator('#simPending')).toContainText('leaf01');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await send('nv config diff');
  await expect(log).toContainText('+ ' + answer);
  await page.locator('[data-sim-node="spine01"]').click();
  await expect(page.locator('#simDiscard')).toHaveCount(0);
  await send('nv config apply');
  await expect(log).toContainText('spine01 没有待应用的改动');
  await page.locator('[data-sim-node="leaf01"]').click();
  await page.locator('#simDiscard').click();
  await expect(page.locator('#simDiscard')).toHaveCount(0);
  await send(answer);
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(goal).toContainText('修复成功');
  await expect(page.locator('#sim')).toHaveAttribute('data-sessions', '16');
  await send('ping spine01');
  await expect(log).toContainText('3 received');
  await page.locator('[data-link="leaf01:swp3"]').press('Enter');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await expect(goal).toContainText('BGP 会话未建立');
  await page.locator('#simReconnect').click();
  await expect(goal).toHaveAttribute('data-complete', 'true');
  await send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected');
  await send('nv config apply');
  await expect(goal).toContainText('ping 检查失败');
  await page.locator('#simRestart').click();
  await expect(page.locator('#sim')).toHaveAttribute('data-sessions', '14');
  await expect(log).not.toContainText('3 received');
  expect(errors).toEqual([]);
});

test('practice lab builds a session on blank switches and keeps the hall unchanged', async ({page}) => {
  const errors = await openApp(page, `/?lang=en${HALL}`);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  await page.locator('#simMode').selectOption('empty');
  await expect(page.locator('#simGoal')).toContainText('0/8 BGP sessions');
  const stage = page.locator('#simTry button', {hasText: 'nv config patch'});
  const apply = page.locator('.sim-pending button', {hasText: 'nv config apply'});
  await stage.click();
  await apply.click();
  await page.locator('[data-sim-node="spine01"]').click();
  await stage.click();
  await expect(page.locator('#simGoal')).toContainText('0/8 BGP sessions');
  await apply.click();
  await expect(page.locator('#simGoal')).toContainText('1/8 BGP sessions');
  const input = page.locator('#simInput');
  await input.fill('nv unset vrf default router bgp neighbor swp1');
  await input.press('Enter');
  await apply.click();
  await expect(page.locator('#simGoal')).toContainText('0/8 BGP sessions');
  // Closing keeps the session; switching exercises clears it
  await page.locator('#simClose').click();
  await page.locator('#simOpen').click();
  await expect(page.locator('#simMode')).toHaveValue('empty');
  await expect(page.locator('#simGoal')).toContainText('0/8 BGP sessions');
  await page.locator('#simMode').selectOption('ready');
  await expect(page.locator('#sim')).toHaveAttribute('data-sessions', '16');
  expect(page.url()).toContain('@f:1_rail_sx');
  expect(errors).toEqual([]);
});

function mixedActions(page: Page){
  const probe = page.locator('#simProbe button'), log = page.locator('#simOut');
  const input = page.locator('#simInput'), next = page.locator('#simNext');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const inspect = async () => {
    if ((await page.locator('#simGoal').innerText()).includes('Waiting for peer')){
      await probe.nth(2).click();
      return (await log.innerText()).includes('No local AS') ? 'missing-local-as' : 'missing-peer';
    }
    await probe.last().click();
    return (await log.innerText()).includes('Network is unreachable') ? 'forward-route' : 'missing-route';
  };
  const repair = async (fault: string) => {
    if (fault === 'forward-route') await probe.nth(1).click();
    await send(fault === 'missing-local-as' ? 'nv set router bgp autonomous-system 65200' :
      fault === 'missing-peer' ? 'nv set vrf default router bgp neighbor swp1 remote-as external' :
        'nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
    await expect(next).toBeDisabled();
    await send('nv config apply');
    await expect(next).toBeEnabled();
    await expect(page.locator('#simReview')).toBeVisible();
  };
  return {inspect, repair};
}

test('a perfect mixed set offers only a fresh set and no missed diagnoses', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=mixed');
  const {inspect, repair} = mixedActions(page);
  const next = page.locator('#simNext');
  for (let i = 0; i < 4; i++){
    const fault = await inspect();
    await page.locator(`#simMixedDiagnosis button[value="${fault}"]`).click();
    await repair(fault);
    if (i < 3) await next.click();
  }
  await expect(page.locator('#simMixedResults caption')).toContainText('100% (4/4)');
  await expect(page.locator('#simRetryMissed, #simRestart, #simOriginalScore')).toHaveCount(0);
  await expect(next).toHaveText('New set');
  await next.click();
  await expect(page.locator('#simMixedProgress strong')).toContainText('0/4');
  expect(errors).toEqual([]);
});

for (const lang of ['en', 'zh']){
  test(`mixed practice verifies all four faults and keeps first diagnoses in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=mixed&source=private`);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async (text: string) => sessionStorage.setItem('mixedCopy', text),
      }});
    });
    const copy = page.locator('#simCopyMixed'), single = page.locator('#simCopyDebrief');
    const clipboard = () => page.evaluate(() => sessionStorage.getItem('mixedCopy'));
    const expectedLink = new URL(`/?lang=${lang}&lab=mixed`, page.url()).href;
    const mode = page.locator('#simMode'), next = page.locator('#simNext'), progress = page.locator('#simMixedProgress strong');
    const results = page.locator('#simMixedResults'), guesses = page.locator('#simMixedDiagnosis button');
    const {inspect, repair} = mixedActions(page);
    const input = page.locator('#simInput'), retry = page.locator('#simRetryMissed');
    const faults: string[] = [], predictions: string[] = [];
    for (let i = 0; i < 4; i++){
      await expect(mode).toHaveValue('mixed');
      expect(new URL(page.url()).searchParams.get('lab')).toBe('mixed');
      await expect(progress).toContainText(`${i + 1}/4`);
      await expect(progress).toContainText(`${i}/4`);
      await expect(next).toBeDisabled();
      await expect(page.locator('#simMixedDebrief, #simMixedResults, #simReview, #simCaseId, #simChecks, #simConnectivity, .sim-link.bgp')).toHaveCount(0);
      await expect(guesses).toHaveCount(2);
      const fault = await inspect();
      const correct = page.locator(`#simMixedDiagnosis button[value="${fault}"]`);
      faults.push(await correct.innerText());
      if (i === 1) predictions.push('—');
      else {
        const choice = i === 0 ? page.locator(`#simMixedDiagnosis button:not([value="${fault}"])`) : correct;
        predictions.push(await choice.innerText());
        await choice.click();
        await expect(guesses).toHaveCount(0);
        await expect(page.locator('#simReview')).toHaveCount(0);
      }
      if (i === 0){
        await input.fill('temporary draft');
        await page.locator('#simRestart').click();
        await expect(input).toHaveValue('');
        await expect(page.locator('#simMixedDiagnosis')).toContainText(predictions[0]);
        expect(await inspect()).toBe(fault);
      }
      await repair(fault);
      await expect(single).toHaveText(zh ? '复制本题复盘' : 'Copy round debrief');
      if (i < 3) await expect(copy).toHaveCount(0);
      if (i === 1 || i === 3){
        await page.locator('[data-link="leaf01:swp3"]').press('Enter');
        await expect(next).toBeDisabled();
        await expect(results).toHaveCount(0);
        await expect(retry).toHaveCount(0);
        await expect(copy).toHaveCount(0);
        await expect(guesses).toHaveCount(0);
        await page.locator('#simReconnect').click();
        await expect(next).toBeEnabled();
      }
      if (i < 3) await next.click();
    }
    expect(new Set(faults).size).toBe(4);
    await expect(progress).toContainText(zh ? '已修复 4/4' : 'Repaired 4/4');
    await expect(results.locator('caption')).toContainText('67%');
    await expect(results.locator('tbody td:nth-child(2)')).toHaveText(predictions);
    await expect(results.locator('tbody td:nth-child(3)')).toHaveText(faults);
    await expect(results.locator('tbody td:last-child')).toHaveText(zh ? ['错误', '未作答', '正确', '正确'] : ['Incorrect', 'Skipped', 'Correct', 'Correct']);
    await page.keyboard.press('Escape');
    await expect(page.locator('#sim')).toHaveCount(0);
    await page.locator('#practiceOpen').click();
    await expect(mode).toHaveValue('mixed');
    await expect(results.locator('tbody td:nth-child(2)')).toHaveText(predictions);
    await expect(results.locator('tbody td:nth-child(3)')).toHaveText(faults);
    await expect(next).toHaveText(zh ? '再练一组' : 'New set');
    await expect(retry).toContainText(zh ? '复练错题和未作答题（2 题）' : 'Retry incorrect and skipped diagnoses (2)');
    await input.fill('draft from completed set');
    expect(await clipboard()).toBeNull();
    await expect(copy).toHaveText(zh ? '复制整组复盘' : 'Copy set summary');
    await copy.click();
    await expect(page.locator('#simMixedDebrief')).toContainText(zh ? '复盘摘要已复制' : 'Debrief copied');
    await expect(input).toHaveValue('draft from completed set');
    const first = (await clipboard())!;
    expect(first).toContain('67%');
    expect(first).not.toContain(zh ? '专项复练' : 'Follow-up');
    expect(first.split('\n').at(-1)).toBe(expectedLink);
    expect(first).not.toMatch(/private|draft|leaf01|spine01|swp|10\.255|nv set|nv config/);
    await single.click();
    const round = await clipboard();
    expect(round).toMatch(/lab=(peer|route)-challenge$/);
    expect(round).not.toContain('67%');
    await retry.click();
    await expect(input).toHaveValue('');
    const prior = page.locator('#simOriginalScore'), original = page.locator('#simOriginalResults');
    const retried: string[] = [];
    for (let i = 0; i < 2; i++){
      await expect(progress).toContainText(zh ? '专项复练' : 'Follow-up');
      await expect(progress).toContainText(`${i + 1}/2`);
      await expect(prior).toContainText('67%');
      await expect(page.locator('#simMixedDebrief, #simOriginalResults, #simMixedResults, #simReview, #simRetryMissed, #simDebrief')).toHaveCount(0);
      await expect(next).toBeDisabled();
      await expect(guesses).toHaveCount(2);
      const fault = await inspect();
      const correct = page.locator(`#simMixedDiagnosis button[value="${fault}"]`);
      retried.push(await correct.innerText());
      await correct.click();
      if (i === 0){
        await page.locator('#simClose').click();
        await page.locator('#practiceOpen').click();
        await expect(prior).toContainText('67%');
        await expect(page.locator('#simMixedDiagnosis')).toContainText(retried[0]);
        await expect(guesses).toHaveCount(0);
        await page.locator('#simRestart').click();
        await expect(guesses).toHaveCount(0);
        expect(await inspect()).toBe(fault);
      }
      await repair(fault);
      if (i === 0){
        await expect(copy).toHaveCount(0);
        await next.click();
      }
    }
    expect([...retried].sort()).toEqual(faults.slice(0, 2).sort());
    await expect(results.locator('caption')).toContainText('100%');
    await expect(results.locator('tbody td:nth-child(3)')).toHaveText(retried);
    expect(await clipboard()).toBe(round);
    await copy.click();
    const combined = (await clipboard())!;
    expect(combined.split('\n\n')[1]).toBe(first.split('\n\n')[1]);
    expect(combined.split('\n\n')[2]).toContain('100%');
    expect(combined.split('\n').at(-1)).toBe(expectedLink);
    await expect(prior.locator('summary')).toContainText('67%');
    await prior.locator('summary').click();
    await expect(original).toBeVisible();
    await expect(original.locator('tbody td:nth-child(2)')).toHaveText(predictions);
    await expect(original.locator('tbody td:nth-child(3)')).toHaveText(faults);
    await expect(retry).toHaveCount(0);
    await page.locator('[data-link="leaf01:swp3"]').press('Enter');
    await expect(next).toBeDisabled();
    await expect(prior).toContainText('67%');
    await expect(original).toHaveCount(0);
    await expect(results).toHaveCount(0);
    await expect(copy).toHaveCount(0);
    await page.locator('#simReconnect').click();
    await expect(results.locator('caption')).toContainText('100%');
    await expect(page.locator('#simMixedDebrief')).toContainText(zh ? '随机开始新一组' : 'new random set');
    await next.click();
    await expect(copy).toHaveCount(0);
    await expect(prior).toHaveCount(0);
    await expect(progress).toContainText('0/4');
    await expect(guesses).toHaveCount(2);
    await expect(results).toHaveCount(0);
    await guesses.first().click();
    await mode.selectOption('route-challenge');
    await expect(page.locator('#simMixedProgress')).toHaveCount(0);
    await expect(page.locator('#simDiagnosis')).toHaveValue('');
    await mode.selectOption('mixed');
    await expect(guesses).toHaveCount(2);
    await page.locator('#simClose').click();
    await expect(page.locator('#sim')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has('lab')).toBe(false);
    expect(errors).toEqual([]);
  });

  test(`route challenge keeps the direction hidden until both paths work in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=route-challenge&source=private` + HALL);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async (text: string) => sessionStorage.setItem('routeReview', text),
      }});
    });
    const sim = page.locator('#sim'), goal = page.locator('#simGoal'), mode = page.locator('#simMode');
    const probe = page.locator('#simProbe button'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const choice = page.locator('#simDiagnosis'), review = page.locator('#simReview');
    const missing = zh ? '没有路由' : 'no route';
    await expect(mode).toHaveValue('route-challenge');
    const blind = await page.locator('.sim-exercise').innerText();
    const inspect = async () => {
      expect(new URL(page.url()).searchParams.get('lab')).toBe('route-challenge');
      await expect(choice).toHaveValue('');
      await expect(goal).toHaveAttribute('data-complete', 'false');
      await expect(probe).toHaveCount(4);
      await expect(sim.locator('#simReview, #simChecks, #simHints, #simFill, #simCaseId, #simCopyCase, [data-ok], .sim-link.bgp')).toHaveCount(0);
      await expect(page.locator('#simTry')).not.toContainText('fabric.txt');
      expect(await page.locator('.sim-exercise').innerText()).toBe(blind);
      await input.fill('leaf draft');
      await probe.first().click();
      await expect(log).toContainText(/session-state +established/);
      await probe.nth(1).click();
      await expect(sim).toHaveAttribute('data-node', 'spine01');
      await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.1.1/32');
      const forward = (await log.innerText()).includes('ResolvedViaIntf');
      if (!forward) await expect(log).toContainText(missing + ' 10.255.1.1/32');
      await input.fill('spine draft');
      await probe.nth(2).click();
      await expect(sim).toHaveAttribute('data-node', 'leaf01');
      await expect(input).toHaveValue('leaf draft');
      await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.2.1/32');
      await expect(log).toContainText(forward ? missing + ' 10.255.2.1/32' : 'ResolvedViaIntf');
      await probe.last().click();
      await expect(log).toContainText(forward ? 'Network is unreachable' : '100% packet loss');
      return forward;
    };
    const first = await inspect();
    await choice.selectOption('forward-route');
    await page.locator('#simRestart').click();
    for (const next of [false, true]){
      if (next) await page.locator('#simNext').click();
      const forward = await inspect();
      expect(forward).toBe(next ? !first : first);
      await choice.selectOption(forward !== next ? 'forward-route' : 'missing-route');
      if (forward) await probe.nth(1).click();
      await expect(input).toHaveValue(forward ? 'spine draft' : 'leaf draft');
      await input.fill('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
      await input.press('Enter');
      await expect(page.locator('#simPreviewSessions, #simReview, #simConnectivity, #simDebrief')).toHaveCount(0);
      await expect(goal).toHaveAttribute('data-complete', 'false');
      await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
      await expect(goal).toHaveAttribute('data-complete', 'true');
      await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(4);
      await expect(review).toContainText(next ? (zh ? '判断与原始故障不符' : 'differed from') : (zh ? '判断正确' : 'matched the fault'));
      await expect(review).toContainText(forward ? 'Network is unreachable' : '100% packet loss');
      await expect(review).toContainText('10.255.1.1/32');
      await expect(review).toContainText('10.255.2.1/32');
      await expect(page.locator('#simDebrief')).toContainText(zh ? '随机抽题' : 'random round');
      expect(await page.evaluate(() => sessionStorage.getItem('routeReview'))).toBeNull();
      await input.fill('private draft');
      await page.locator('#simCopyDebrief').click();
      await expect(input).toHaveValue('private draft');
      await expect(page.locator('#simDebrief')).toContainText(zh ? '复盘摘要已复制' : 'Debrief copied');
      const copied = await page.evaluate(() => {
        const text = sessionStorage.getItem('routeReview');
        sessionStorage.removeItem('routeReview');
        return text!;
      });
      expect(copied).toContain(zh ? '你的判断' : 'Your diagnosis');
      expect(copied).toContain(forward ? 'Network is unreachable' : '100% packet loss');
      expect(copied).toContain(zh ? '随机抽题' : 'random round');
      expect(copied.split('\n').at(-1)).toBe(new URL(`/?lang=${lang}&lab=route-challenge`, page.url()).href);
      expect(copied).not.toMatch(/private|layout|case-v1|draft|nv set|nv config|cumulus@/);
      await page.locator('#simChecks button').last().click();
      await expect(log).toContainText('3 received');
    }
    await mode.selectOption('challenge');
    await expect(page.locator('#simCaseId')).toBeVisible();
    await mode.selectOption('route-challenge');
    await expect(page.locator('#simCaseId')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('lab')).toBe('route-challenge');
    expect(errors).toEqual([]);
  });

  test(`Waiting for peer challenge hides both causes and reviews the original fault in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=peer-challenge`);
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
    const sim = page.locator('#sim'), mode = page.locator('#simMode'), goal = page.locator('#simGoal');
    const probe = page.locator('#simProbe button'), log = page.locator('#simOut'), input = page.locator('#simInput');
    const choice = page.locator('#simDiagnosis'), review = page.locator('#simReview');
    const send = async (cmd: string) => { await input.fill(cmd); await input.press('Enter'); };
    await expect(mode).toHaveValue('peer-challenge');
    const initial = await page.locator('.sim-exercise').innerText();
    const inspect = async () => {
      expect(new URL(page.url()).searchParams.get('lab')).toBe('peer-challenge');
      await expect(choice).toHaveValue('');
      await expect(goal).toContainText('Waiting for peer');
      await expect(goal).toHaveAttribute('data-complete', 'false');
      await expect(sim).not.toHaveAttribute('data-sessions');
      await expect(sim.locator('#simReview, #simChecks, #simHints, #simFill, #simCaseId, #simCopyCase, #simDownPeers, [data-ok], .sim-link.bgp')).toHaveCount(0);
      await expect(page.locator('#simTry')).not.toContainText('fabric.txt');
      await expect(page.locator('#simSpineSessions')).not.toContainText('/4');
      expect(await page.locator('.sim-exercise').innerText()).toBe(initial);
      await input.fill('leaf draft');
      await probe.first().click();
      await expect(log).toContainText(/last-reset-reason +Waiting for peer/);
      await probe.nth(2).click();
      await expect(sim).toHaveAttribute('data-node', 'spine01');
      const missingAs = (await log.innerText()).includes('No local AS');
      if (!missingAs) await expect(log).toContainText(zh ? '没有配置 BGP 邻居' : 'no BGP neighbor');
      await probe.nth(3).click();
      await expect(log).toContainText('nv show router bgp');
      return missingAs;
    };
    const first = await inspect();
    await choice.selectOption('missing-peer');
    await send('nv config patch /home/cumulus/datahall/fabric.txt');
    await expect(log).toContainText(zh ? '不提供参考配置' : 'omits the reference');
    await page.locator('#simRestart').click();
    for (const next of [false, true]){
      if (next) await page.locator('#simNext').click();
      const missingAs = await inspect();
      expect(missingAs).toBe(next ? !first : first);
      // Make one right and one wrong prediction. Neither gives feedback while the fault persists.
      await choice.selectOption(missingAs !== next ? 'missing-local-as' : 'missing-peer');
      await send(missingAs ? 'nv set router bgp autonomous-system 65200'
        : 'nv set vrf default router bgp neighbor swp1 remote-as external');
      await expect(page.locator('#simPreviewSessions, #simReview, #simConnectivity, #simDebrief')).toHaveCount(0);
      await expect(goal).toHaveAttribute('data-complete', 'false');
      await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
      await expect(goal).toHaveAttribute('data-complete', 'true');
      await expect(review).toContainText(next ? (zh ? '判断与原始故障不符' : 'differed from') : (zh ? '判断正确' : 'matched the fault'));
      await expect(review).toContainText(missingAs ? 'No local AS' : (zh ? '未配置 BGP 邻居' : 'no BGP neighbor'));
      const field = page.locator('#simDebriefText');
      await expect(field).toHaveCount(0);
      await page.locator('#simCopyDebrief').click();
      await expect(field).toBeVisible();
      const manual = await field.inputValue();
      expect(manual).toContain(zh ? '全部计划 BGP 会话' : 'All planned BGP sessions');
      expect(manual).toContain(next ? (zh ? '判断与原始故障不符' : 'differed from') : (zh ? '判断正确' : 'matched the fault'));
      expect(manual.split('\n').at(-1)).toBe(new URL(`/?lang=${lang}&lab=peer-challenge`, page.url()).href);
      await field.click();
      expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(manual);
      await page.locator('[data-link="leaf04:swp3"]').press('Enter');
      await expect(page.locator('#simDebrief')).toHaveCount(0);
      await page.locator('#simReconnect').click();
      await expect(page.locator('#simCopyDebrief')).toBeVisible();
      await expect(field).toHaveCount(0);
      await expect(page.locator('#simSpineSessions')).toContainText('4/4');
      await page.locator('#simChecks button').last().click();
      await expect(log).toContainText('3 received');
      await expect(input).toHaveValue('leaf draft');
    }
    await mode.selectOption('challenge');
    await expect(page.locator('#simCaseId')).toBeVisible();
    await mode.selectOption('peer-challenge');
    await expect(choice).toHaveValue('');
    await expect(page.locator('#simCaseId')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('lab')).toBe('peer-challenge');
    expect(errors).toEqual([]);
  });

  test(`missing local AS exercise grades every planned spine session in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=missing-local-as`);
    const mode = page.locator('#simMode'), checks = page.locator('#simChecks button'), goal = page.locator('#simGoal');
    const input = page.locator('#simInput'), log = page.locator('#simOut'), sessions = page.locator('#simSpineSessions');
    const cable = page.locator('[data-link="leaf04:swp3"]'), preview = page.locator('#simPreviewSpine td');
    await expect(mode).toHaveValue('missing-local-as');
    await expect(goal).toContainText('Waiting for peer');
    await expect(checks.nth(2)).toHaveText('BGP · spine01 swp1 · idle');
    await expect(checks.nth(3)).toHaveText('spine01 · AS ' + (zh ? '未配置' : 'Not set'));
    await expect(sessions).toContainText('0/4');
    await input.fill('leaf draft');
    await checks.first().click();
    await expect(log).toContainText(/last-reset-reason +Waiting for peer/);
    await checks.nth(2).click();
    await expect(log).toContainText(/last-reset-reason +No local AS/);
    await checks.nth(3).click();
    await expect(log).toContainText('nv show router bgp');
    await sessions.click();
    await expect(log).toContainText(/swp4 +idle/);
    await checks.first().click();
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#sim details summary').click();
    await page.locator('#simFill').click();
    await expect(page.locator('#sim')).toHaveAttribute('data-node', 'spine01');
    await expect(input).toHaveValue('nv set router bgp autonomous-system 65200');
    await input.press('Enter');
    await page.locator('#simPreviewSessions').click();
    await expect(preview).toHaveText(['0/4', '4/4']);
    await expect(page.locator('[data-session-change="up"]')).toHaveCount(4);
    await expect(sessions).toContainText('0/4');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await cable.press('Enter');
    await expect(preview).toHaveText(['0/4', '3/4']);
    await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
    await expect(sessions).toContainText('3/4');
    await expect(checks.last()).toHaveAttribute('data-ok', 'true');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    const down = page.locator('#simDownPeers button');
    await expect(down).toHaveText(['spine01 swp4 ↔ leaf04 swp3']);
    await down.click();
    await expect(log).toContainText(/last-reset-reason +Interface down/);
    await cable.press('Enter');
    await expect(down).toHaveCount(0);
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(sessions).toContainText('4/4');
    await checks.last().click();
    await expect(log).toContainText('3 received');
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#simRestart').click();
    await expect(sessions).toContainText('0/4');
    await mode.selectOption('missing-peer');
    await expect(sessions).toHaveCount(0);
    await expect(checks.nth(2)).toHaveText('BGP · spine01 swp1 · ' + (zh ? '缺失' : 'missing'));
    await mode.selectOption('missing-local-as');
    expect(new URL(page.url()).searchParams.get('lab')).toBe('missing-local-as');
    await expect(sessions).toContainText('0/4');
    expect(errors).toEqual([]);
  });

  test(`guided missing peer exercise compares both neighbors and local AS numbers in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=missing-peer`);
    const sim = page.locator('#sim'), mode = page.locator('#simMode'), goal = page.locator('#simGoal');
    const checks = page.locator('#simChecks button'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const fill = page.locator('#simFill'), apply = page.locator('.sim-pending button', {hasText: 'nv config apply'});
    await expect(mode).toHaveValue('missing-peer');
    await expect(sim).toHaveAttribute('data-links-down', '0');
    await expect(goal).toContainText('Waiting for peer');
    await expect(checks.nth(0)).toHaveText('BGP · leaf01 swp3 · idle');
    await expect(checks.nth(2)).toHaveText('BGP · spine01 swp1 · ' + (zh ? '缺失' : 'missing'));
    await input.fill('leaf draft');
    await checks.nth(0).click();
    await expect(log).toContainText(/last-reset-reason +Waiting for peer/);
    await checks.nth(1).click();
    await expect(log).toContainText(/autonomous-system +65101 +65101/);
    await checks.nth(2).click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(log).toContainText(zh ? 'swp1 上没有配置 BGP 邻居' : 'no BGP neighbor is configured on swp1');
    await checks.nth(3).click();
    await expect(log).toContainText(/autonomous-system +65200 +65200/);
    await input.fill('spine draft');
    await checks.nth(0).click();
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#sim details summary').click();
    await expect(fill).toHaveText(zh ? '替换 spine01 的草稿' : 'Replace draft on spine01');
    await fill.click();
    await expect(input).toHaveValue('nv set vrf default router bgp neighbor swp1 remote-as external');
    await input.press('Enter');
    await page.locator('#simPreviewSessions').click();
    await expect(page.locator('[data-session-change="up"] code')).toHaveText('spine01 swp1 ↔ leaf01 swp3');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await apply.click();
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(6);
    await checks.last().click();
    await expect(log).toContainText('3 received');
    await expect(input).toHaveValue('leaf draft');

    await checks.nth(2).click();
    await input.fill('nv unset router bgp autonomous-system');
    await input.press('Enter');
    await apply.click();
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await expect(checks.nth(3)).toHaveText('spine01 · AS ' + (zh ? '未配置' : 'Not set'));
    await expect(fill).toHaveCount(0);
    await checks.nth(2).click();
    await expect(log).toContainText(/last-reset-reason +No local AS/);
    await page.locator('#simRestart').click();
    await expect(goal).toContainText('Waiting for peer');
    await expect(checks.nth(3)).toHaveText('spine01 · AS 65200');
    await mode.selectOption('repair');
    await expect(checks).toHaveCount(3);
    await mode.selectOption('missing-peer');
    expect(new URL(page.url()).searchParams.get('lab')).toBe('missing-peer');
    await expect(page.locator('#simCaseId, #simNext, #simCopyCase, #simProbe')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test(`guided uplink exercise distinguishes a disabled port from a disconnected cable in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=disabled-uplink`);
    const sim = page.locator('#sim'), mode = page.locator('#simMode'), goal = page.locator('#simGoal');
    const checks = page.locator('#simChecks button'), cable = page.locator('[data-link="leaf01:swp3"]');
    const log = page.locator('#simOut'), input = page.locator('#simInput'), fill = page.locator('#simFill');
    await expect(mode).toHaveValue('disabled-uplink');
    await expect(sim).toHaveAttribute('data-sessions', '14');
    await expect(cable).toHaveAttribute('data-down', 'false');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await expect(checks.nth(0)).toHaveText('leaf01 swp3 · admin up · oper down');
    await expect(checks.nth(1)).toHaveText('spine01 swp1 · admin down · oper down');
    await checks.nth(2).click();
    await expect(log).toContainText(/last-reset-reason +Interface down/);
    await input.fill('leaf draft');
    await checks.first().click();
    await expect(log).toContainText(/admin-status +up\s+oper-status +down/);
    await checks.nth(1).click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(log).toContainText('nv show interface swp1 link');
    await expect(log).toContainText(/admin-status +down\s+oper-status +down/);
    await input.fill('spine draft');
    await checks.first().click();
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#sim details summary').click();
    await expect(fill).toHaveText(zh ? '替换 spine01 的草稿' : 'Replace draft on spine01');
    await fill.click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(input).toHaveValue('nv set interface swp1');
    await input.press('Enter');
    await page.locator('#simPreviewSessions').click();
    const change = page.locator('#simSessionChanges [data-session-change="up"] code');
    await expect(change).toHaveText('spine01 swp1 ↔ leaf01 swp3');
    await expect(goal).toHaveAttribute('data-complete', 'false');

    // Re-evaluate the same pending configuration against a disconnected cable.
    await cable.press('Enter');
    await expect(change).toHaveCount(0);
    await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
    await expect(checks.nth(1)).toHaveText('spine01 swp1 · admin up · oper down');
    await expect(goal).toContainText(zh ? '重新连接' : 'Reconnect the cable');
    await expect(fill).toHaveCount(0);
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await cable.press('Enter');
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(5);
    await expect(checks.nth(2)).toHaveText('BGP · established');
    await checks.last().click();
    await expect(log).toContainText('3 received');
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#simRestart').click();
    await expect(checks.nth(1)).toHaveText('spine01 swp1 · admin down · oper down');
    await expect(input).toHaveValue('');
    await mode.selectOption('ready');
    await mode.selectOption('disabled-uplink');
    expect(new URL(page.url()).searchParams.get('lab')).toBe('disabled-uplink');
    await expect(page.locator('#simCaseId, #simNext, #simCopyCase, #simProbe')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test(`guided forward route exercise verifies the applied spine repair in ${lang}`, async ({page}) => {
    const zh = lang === 'zh';
    const errors = await openApp(page, `/?lang=${lang}&lab=forward-route`);
    const sim = page.locator('#sim'), mode = page.locator('#simMode'), checks = page.locator('#simChecks button');
    const input = page.locator('#simInput'), log = page.locator('#simOut'), goal = page.locator('#simGoal');
    const fill = page.locator('#simFill'), preview = page.locator('#simConnectivity');
    await expect(mode).toHaveValue('forward-route');
    await expect(sim).toHaveAttribute('data-sessions', '16');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await expect(page.locator('#simCaseId, #simNext, #simCopyCase, #simProbe')).toHaveCount(0);
    await expect(checks).toHaveCount(4);
    await expect(checks.nth(0)).toHaveAttribute('data-ok', 'true');
    await expect(checks.nth(1)).toHaveAttribute('data-ok', 'true');
    await expect(checks.nth(2)).toHaveText(zh ? '去程路由 · 缺失' : 'Forward route · missing');
    await expect(checks.nth(3)).toHaveAttribute('data-ok', 'false');
    await input.fill('leaf draft');
    await checks.nth(1).click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(log).toContainText('ResolvedViaIntf');
    await checks.nth(2).click();
    await expect(sim).toHaveAttribute('data-node', 'leaf01');
    await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.2.1/32');
    await expect(log).toContainText(zh ? '没有路由 10.255.2.1/32' : 'no route 10.255.2.1/32');
    await checks.last().click();
    await expect(log).toContainText('Network is unreachable');
    await page.locator('#sim details summary').click();
    await expect(fill).toHaveText(zh ? '填入 spine01 终端' : 'Insert command on spine01');
    await page.locator('#sim details button').first().click();
    await expect(log).toContainText(/10\.255\.2\.1\/32\s+127\.0\.0\.1\/8/);
    await input.fill('spine draft');
    await checks.nth(2).click();
    await expect(input).toHaveValue('leaf draft');
    await expect(fill).toHaveText(zh ? '替换 spine01 的草稿' : 'Replace draft on spine01');
    await fill.click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(input).toHaveValue('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
    await input.press('Enter');
    await page.locator('#simPreviewSessions').click();
    await expect(preview.locator('tbody th').nth(1)).toContainText('leaf01 · 10.255.2.1/32');
    await expect(preview.locator('tbody td')).toHaveText(zh ? ['已学习', '已学习', '缺失', '已学习', '不通', '通']
      : ['learned', 'learned', 'missing', 'learned', 'failed', 'passed']);
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(4);
    await checks.nth(2).click();
    await expect(log).toContainText('ResolvedViaIntf');
    await checks.last().click();
    await expect(log).toContainText('3 received');
    await expect(input).toHaveValue('leaf draft');
    await page.locator('#simRestart').click();
    await expect(checks.nth(2)).toHaveAttribute('data-ok', 'false');
    await expect(input).toHaveValue('');
    await mode.selectOption('missing-route');
    await expect(checks).toHaveCount(3);
    await expect(checks.nth(1)).toHaveAttribute('data-ok', 'false');
    await mode.selectOption('forward-route');
    expect(new URL(page.url()).searchParams.get('lab')).toBe('forward-route');
    await page.reload();
    await expect(mode).toHaveValue('forward-route');
    await expect(checks.nth(2)).toHaveAttribute('data-ok', 'false');
    expect(errors).toEqual([]);
  });
}

for (const {mode, lang, state, evidence, answer} of [
  {mode: 'as-mismatch', lang: 'en', state: 'idle', evidence: 'Bad peer AS',
    answer: 'nv set vrf default router bgp neighbor swp3 remote-as external'},
  {mode: 'missing-route', lang: 'zh', state: 'established', evidence: /tx-prefix +0/,
    answer: 'nv set vrf default router bgp address-family ipv4-unicast redistribute connected'},
]){
  test(`practice lab opens ${mode}, inspects both switches and verifies the applied fix`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=${mode}`);
    const sim = page.locator('#sim'), checks = page.locator('#simChecks button'), log = page.locator('#simOut');
    const goal = page.locator('#simGoal'), input = page.locator('#simInput');
    await expect(page.locator('#simMode')).toHaveValue(mode);
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await expect(checks.first()).toContainText(state);
    await checks.first().click();
    await expect(log).toContainText(evidence);
    await checks.nth(2).click();
    await expect(log).toContainText(mode === 'as-mismatch' ? 'Network is unreachable' : '100% packet loss');
    await checks.nth(1).click();
    await expect(sim).toHaveAttribute('data-node', 'spine01');
    await expect(log).toContainText('nv show vrf default router rib ipv4 route 10.255.1.1/32');
    await expect(log).toContainText(lang === 'zh' ? '没有路由' : 'no route');
    await page.locator('#sim details summary').click();
    await page.locator('#simFill').click();
    await expect(sim).toHaveAttribute('data-node', 'leaf01');
    await expect(input).toHaveValue(answer);
    await expect(page.locator('#simDiscard')).toHaveCount(0);
    await input.press('Enter');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(3);
    await checks.nth(1).click();
    await expect(log).toContainText('ResolvedViaIntf');
    await checks.nth(2).click();
    await expect(log).toContainText('3 received');
    await page.locator('#simRestart').click();
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await page.locator('#simClose').click();
    await expect(sim).toHaveCount(0);
    expect(new URL(page.url()).search).toBe(`?lang=${lang}`);
    expect(errors).toEqual([]);
  });
}

test('random challenge hides the answer, repeats the same case and explains each repair', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=challenge');
  const sim = page.locator('#sim'), goal = page.locator('#simGoal'), log = page.locator('#simOut');
  const input = page.locator('#simInput'), probes = page.locator('#simProbe button');
  const send = async (cmd: string) => { await input.fill(cmd); await input.press('Enter'); };
  await expect(page.locator('#simMode')).toHaveValue('challenge');
  const inspect = async () => {
    await expect(goal).toContainText('failed ping');
    await expect(goal).toHaveAttribute('data-complete', 'false');
    await expect(sim.locator('#simReview, #simChecks, details, [data-ok], .sim-link.bgp')).toHaveCount(0);
    await expect(page.locator('#simTry')).not.toContainText('fabric.txt');
    await probes.first().click();
    const evidence = await log.innerText();
    const port = evidence.match(/bgp neighbor (swp\d+)/)?.[1];
    expect(port).toBeTruthy();
    const cause = evidence.includes('no BGP neighbor') ? 'neighbor' : evidence.includes('Bad peer AS') ? 'AS' : 'route';
    if (cause === 'route') expect(evidence).toMatch(/tx-prefix +0/);
    return {port, cause, symptom: await goal.innerText()};
  };
  const first = await inspect();
  await send('nv config patch /home/cumulus/datahall/fabric.txt');
  await expect(log).toContainText('omits the reference');
  await page.locator('#simRestart').click();
  await expect(log).not.toContainText('omits the reference');
  expect(await inspect()).toEqual(first);

  for (let i = 0; i < 2; i++){
    const round = i ? await inspect() : first;
    if (i) expect(round.cause).not.toBe(first.cause);
    await probes.nth(1).click();
    await expect(log).toContainText('no route');
    await probes.last().click();
    await expect(log).toContainText(round.cause === 'route' ? '100% packet loss' : 'Network is unreachable');
    await send(round.cause === 'route' ? 'nv set vrf default router bgp address-family ipv4-unicast redistribute connected'
      : `nv set vrf default router bgp neighbor ${round.port} remote-as external`);
    await expect(page.locator('#simReview')).toHaveCount(0);
    await send('nv config apply');
    await expect(goal).toHaveAttribute('data-complete', 'true');
    await expect(page.locator('#simReview')).toContainText(round.cause === 'neighbor' ? 'no BGP neighbor'
      : round.cause === 'AS' ? 'remote AS' : 'did not advertise connected routes');
    await expect(page.locator('#simChecks button[data-ok=true]')).toHaveCount(3);
    if (!i) await page.locator('#simNext').click();
  }
  await page.locator('#simMode').selectOption('repair');
  await expect(page.locator('#sim details')).toHaveCount(1);
  await expect(page.locator('#simNext')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a first checks link opens a fresh guide while the sender can resume the interrupted probe', async ({page, context}) => {
  const errors = await openApp(page, '/?lang=zh&lab&campaign=private' + HALL);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (url: string) => sessionStorage.setItem('guideUrl', url),
    }});
  });
  const source = page.url(), input = page.locator('#simInput');
  await expect(page.locator('#simCopyGuide')).toHaveCount(0);
  await page.locator('#simFirstStart').click();
  await input.fill('nv unset interface swp1');
  await input.press('Enter');
  await input.fill('private draft');
  await page.locator('#simFirstProbe').click();
  await page.locator('#simFirstProbe').click();
  await page.locator('#simFirstTrace').click();
  await page.locator('#simFirstLink').click();
  await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'compare');
  await page.locator('#simCopyGuide').press('Enter');
  await expect(page.locator('#simShare')).toContainText('链接已复制');
  const link = await page.evaluate(() => sessionStorage.getItem('guideUrl')!);
  expect(link).toBe(new URL('/?lang=zh&lab=first-checks', source).href);
  expect(page.url()).toBe(source);

  const saved = await page.evaluate(() => localStorage.getItem('dchall.v1'));
  const recipient = await context.newPage();
  recipient.on('pageerror', error => errors.push(error.message));
  await recipient.goto(link);
  await recipient.waitForFunction(() => !!window.__datahall);
  expect(recipient.url()).toBe(link);
  await expect(recipient.locator('#simFirst')).toHaveAttribute('data-step', 'neighbors');
  await expect(recipient.locator('#simFirstTitle')).toContainText('首次网络检查');
  await expect(recipient.locator('#sim')).toHaveAttribute('data-links-down', '0');
  await expect(recipient.locator('#simInput')).toHaveValue('');
  await expect(recipient.locator('#simOut')).not.toContainText('nv unset');
  await expect(recipient.locator('#simDiscard, #simFirstPaths, #simInvalidCase, #simCaseId')).toHaveCount(0);
  await recipient.locator('#simFirstProbe').click();
  await expect(recipient.locator('#simFirst')).toHaveAttribute('data-step', 'ping');
  await recipient.reload();
  await expect(recipient.locator('#simFirst')).toHaveAttribute('data-step', 'neighbors');
  await recipient.waitForFunction(() => !!window.__datahall);
  await recipient.locator('#simClose').click();
  await expect(recipient.locator('#sim')).toHaveCount(0);
  expect(new URL(recipient.url()).search).toBe('?lang=zh');
  expect(new URL(recipient.url()).hash).toContain('gb200:4.3');
  expect(await recipient.evaluate(() => localStorage.getItem('dchall.v1'))).toBe(saved);

  await page.locator('#simClose').click();
  await page.locator('#practiceOpen').click();
  await expect(page.locator('#simFirst')).toHaveAttribute('data-step', 'compare');
  await expect(page.locator('#simFirstPaths')).toContainText('spine01');
  await expect(page.locator('#sim')).toHaveAttribute('data-links-down', '1');
  await expect(input).toHaveValue('private draft');
  await expect(page.locator('#simDiscard')).toBeVisible();
  expect(errors).toEqual([]);
});

test('ECMP repair rejects two off-plan spines and restarts from the exercise menu', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=first-checks');
  const mode = page.locator('#simMode'), input = page.locator('#simInput');
  const repair = page.locator('#simEcmp'), link = new URL('/?lang=en&lab=ecmp', page.url()).href;
  await mode.selectOption('ecmp');
  expect(page.url()).toBe(link);
  await page.locator('[data-sim-node="spine01"]').click();
  for (const line of ['nv set router bgp autonomous-system 65210', 'nv config apply']){
    await input.fill(line);
    await input.press('Enter');
  }
  await expect(repair.locator('tbody tr').last().locator('td')).toHaveText(['2', 'spine01, spine02', 'passed']);
  await expect(repair).toHaveAttribute('data-complete', 'false');
  await expect(page.locator('#simGoal')).toContainText('AS numbers still differ');
  await expect(page.locator('#simEcmpHint code')).toHaveCount(2);
  await page.locator('#simRestart').click();
  await expect(repair.locator('tbody tr').last().locator('td')).toHaveText(['2', 'spine01', 'passed']);
  await expect(page.locator('#simEcmpHint code')).toHaveCount(1);
  await mode.selectOption('ready');
  await expect(page.locator('#simEcmp, #simCopyGuide')).toHaveCount(0);
  await expect(page.locator('#simFirstStart')).toBeVisible();
  expect(page.url()).toBe(link.replace('ecmp', 'ready'));
  expect(errors).toEqual([]);
});

test('a shared quiz opens the dual uplink baseline and standalone guide links follow the selected activity', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=dual-uplink');
  const link = new URL('/?lang=en&lab=dual-uplink', page.url()).href;
  expect(page.url()).toBe(link);
  const drill = page.locator('#simUplinks');
  await expect(drill).toHaveAttribute('data-phase', 'baseline');
  await expect(page.locator('#simInvalidCase, #simFirst, #simCaseId')).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.locator('#simUplinkLink').click();
  await page.locator('#simQuizStart').click();
  await page.locator('#simUplinkQuiz input').first().check();
  await page.locator('#simQuizSubmit').click();
  await expect(page.locator('#simQuizResult')).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  await expect(page.locator('#simShare')).toContainText('Dual uplink outage drill');
  await page.locator('#simCopyGuide').click();
  const manual = page.locator('#simGuideUrl');
  await expect(manual).toHaveValue(link);
  await manual.click();
  expect(await manual.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe(link);
  await expect(page.locator('#simQuizResult')).toBeVisible();
  await page.reload();
  await expect(drill).toHaveAttribute('data-phase', 'baseline');
  await expect(drill.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('#simGuideUrl, #simUplinkQuiz, #simQuizResult')).toHaveCount(0);
  await page.locator('#simUplinkExit').click();
  await expect(page.locator('#simCopyGuide')).toHaveCount(0);
  expect(page.url()).toBe(link.replace('dual-uplink', 'ready'));
  await page.locator('#simFirstStart').click();
  expect(page.url()).toBe(link.replace('dual-uplink', 'first-checks'));
  await page.locator('#simMode').selectOption('repair');
  expect(page.url()).toBe(link.replace('dual-uplink', 'repair'));
  await expect(page.locator('#simCopyGuide, #simFirst')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('copying a starter challenge shares only the original case across tabs', async ({page, context}) => {
  const errors = await openApp(page, '/?lang=zh&lab=challenge&campaign=private' + HALL);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (url: string) => sessionStorage.setItem('caseUrl', url),
    }});
  });
  const goal = await page.locator('#simGoal').innerText();
  const id = (await page.locator('#simCaseId').innerText()).match(/\d{2}/)![0];
  const input = page.locator('#simInput');
  for (const line of ['hostname', 'nv set router bgp autonomous-system 65300', 'nv config apply', 'nv unset interface swp1']){
    await input.fill(line);
    await input.press('Enter');
  }
  await page.locator('[data-link]').first().press('Enter');
  await input.fill('private draft');
  await page.locator('#simCopyCase').click();
  await expect(page.locator('#simShare')).toContainText('链接已复制');
  const link = await page.evaluate(() => sessionStorage.getItem('caseUrl')!);
  expect(link).toBe(new URL('/?lang=zh&lab=case-v1-' + id, page.url()).href);
  await expect(page.locator('#simDiscard')).toBeVisible();
  expect(page.url()).toContain('campaign=private');

  const saved = await page.evaluate(() => localStorage.getItem('dchall.v1'));
  const recipient = await context.newPage();
  recipient.on('pageerror', error => errors.push(error.message));
  await recipient.goto(link);
  await recipient.waitForFunction(() => !!window.__datahall);
  expect(recipient.url()).toBe(link);
  await expect(recipient.locator('#simCaseId')).toContainText(id);
  await expect(recipient.locator('#simGoal')).toHaveText(goal);
  await expect(recipient.locator('#sim')).toHaveAttribute('data-links-down', '0');
  await expect(recipient.locator('#simDiscard, #simReview, #simChecks')).toHaveCount(0);
  await expect(recipient.locator('#simOut')).not.toContainText('hostname');
  await expect(recipient.locator('#simInput')).toHaveValue('');
  await expect(input).toHaveValue('private draft');
  await recipient.locator('#simInput').fill('nv show router bgp');
  await recipient.locator('#simInput').press('Enter');
  await expect(recipient.locator('#simOut')).not.toContainText('65300');
  await recipient.locator('#simNext').click();
  await expect(recipient.locator('#simCaseId')).not.toContainText(id);
  const next = await recipient.locator('#simCaseId').innerText();
  expect(recipient.url()).toBe(new URL('/?lang=zh&lab=case-v1-' + next.match(/\d{2}/)![0], link).href);
  await recipient.reload();
  await expect(recipient.locator('#simCaseId')).toHaveText(next);
  await recipient.waitForFunction(() => !!window.__datahall);
  await recipient.locator('#simClose').click();
  await expect(recipient.locator('#sim')).toHaveCount(0);
  expect(new URL(recipient.url()).search).toBe('?lang=zh');
  expect(new URL(recipient.url()).hash).toContain('gb200:4.3');
  expect(await recipient.evaluate(() => localStorage.getItem('dchall.v1'))).toBe(saved);
  expect(errors).toEqual([]);
});

test('copying a solved case offers a clean selectable link when the clipboard is blocked', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-18');
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  await page.locator('#simProbe button').first().click();
  await expect(page.locator('#simOut')).toContainText('Bad peer AS');
  for (const line of ['nv set vrf default router bgp neighbor swp3 remote-as external', 'nv config apply']){
    await page.locator('#simInput').fill(line);
    await page.locator('#simInput').press('Enter');
  }
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
  await page.locator('#simCopyCase').click();
  const manual = page.locator('#simCaseUrl');
  await expect(manual).toHaveValue(page.url());
  await manual.click();
  expect(await manual.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe(page.url());
  await page.reload();
  await expect(page.locator('#simReview, #simCaseUrl')).toHaveCount(0);
  await page.locator('#simProbe button').first().click();
  await expect(page.locator('#simOut')).toContainText('Bad peer AS');
  expect(errors).toEqual([]);
});

test('invalid case links warn instead of drawing a different fault', async ({page}) => {
  const errors = await openApp(page, '/?lab=case-v2-99&lang=en');
  await expect(page.locator('#simInvalidCase')).toContainText('Unknown case');
  await expect(page.locator('#simMode')).toHaveValue('ready');
  await expect(page.locator('#simShare')).toHaveCount(0);
  await page.locator('#simMode').selectOption('challenge');
  await expect(page.locator('#simInvalidCase')).toHaveCount(0);
  await expect(page.locator('#simCopyCase')).toBeVisible();
  expect(errors).toEqual([]);
});

test('custom mixed summaries allow manual selection without copying the design or drafts', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&source=private' + HALL);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  await page.locator('#simMode').selectOption('mixed');
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  const {inspect, repair} = mixedActions(page);
  const copy = page.locator('#simCopyMixed'), field = page.locator('#simMixedDebriefText');
  const input = page.locator('#simInput');
  for (let i = 0; i < 4; i++){
    await expect(copy).toHaveCount(0);
    await input.fill('private-note');
    await input.press('Enter');
    await repair(await inspect());
    if (i < 3) await page.locator('#simNext').click();
  }
  await input.fill('private draft');
  await expect(field).toHaveCount(0);
  await copy.click();
  await expect(field).toBeVisible();
  await expect(page.locator('#simDebriefText')).toHaveCount(0);
  const text = await field.inputValue();
  expect(text).toContain('Skipped 4');
  expect(text).not.toMatch(/%|private|draft|layout|leaf01|spine01|swp|GB300|10\.255|65200|nv set|nv config/);
  expect(text.split('\n').at(-1)).toBe(new URL('/?lang=en&lab=mixed', page.url()).href);
  await field.click();
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(text);
  await page.locator('#simCopyDebrief').click();
  await expect(page.locator('#simDebriefText')).toBeVisible();
  await expect(field).toHaveValue(text);
  await expect(input).toHaveValue('private draft');
  await page.locator('[data-link="leaf01:swp3"]').press('Enter');
  await expect(field).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await page.locator('#simReconnect').click();
  await expect(copy).toBeVisible();
  await expect(field).toHaveCount(0);
  await copy.click();
  await expect(field).toHaveValue(text);
  await page.locator('#simRetryMissed').click();
  await expect(page.locator('#simMixedDebrief, #simDebrief')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('mixed practice resumes the custom plane with the first diagnosis until reload', async ({page}) => {
  const errors = await openApp(page, '/?lang=en' + HALL);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  const url = page.url();
  const mode = page.locator('#simMode');
  await mode.selectOption('mixed');
  const choice = page.locator('#simMixedDiagnosis button').first();
  const prediction = await choice.innerText();
  await choice.click();
  await expect(page.locator('#simMixedDiagnosis button')).toHaveCount(0);
  await expect(page.locator('#simCaseId, #simReview')).toHaveCount(0);
  await page.locator('#simClose').click();
  await page.locator('#simOpen').click();
  await expect(mode).toHaveValue('mixed');
  await expect(page.locator('#simMixedDiagnosis')).toContainText(prediction);
  await expect(page.locator('#simMixedDiagnosis button')).toHaveCount(0);
  await expect(page.locator('#simMixedProgress')).toContainText('0/4');
  expect(page.url()).toBe(url);
  await page.reload();
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  await expect(mode).toHaveValue('ready');
  await mode.selectOption('mixed');
  await expect(page.locator('#simMixedDiagnosis button')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('blind debrief on a custom plane omits the design and an unanswered diagnosis', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&source=private' + HALL);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  await page.locator('#simMode').selectOption('route-challenge');
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  const probes = page.locator('#simProbe button'), input = page.locator('#simInput');
  await probes.last().click();
  const forward = (await page.locator('#simOut').innerText()).includes('Network is unreachable');
  if (forward) await probes.nth(1).click();
  for (const line of ['private-note', 'nv set vrf default router bgp address-family ipv4-unicast redistribute connected', 'nv config apply']){
    await input.fill(line);
    await input.press('Enter');
  }
  await page.locator('#simCopyDebrief').click();
  const text = await page.locator('#simDebriefText').inputValue();
  expect(text).toContain(forward ? 'Network is unreachable' : '100% packet loss');
  expect(text).not.toMatch(/Your diagnosis|private|layout|leaf01|spine01|swp|GB300|10\.255|nv set|nv config/);
  expect(text.split('\n').at(-1)).toBe(new URL('/?lang=en&lab=route-challenge', page.url()).href);
  await page.locator('#simRestart').click();
  await expect(page.locator('#simDebrief')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a verified challenge copies a Chinese debrief on request and keeps the case link separate', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-02&source=private' + HALL);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async (text: string) => sessionStorage.setItem('copied', text),
    }});
  });
  const copied = () => page.evaluate(() => sessionStorage.getItem('copied'));
  const input = page.locator('#simInput'), copy = page.locator('#simCopyDebrief');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('private-note');
  await send('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
  await expect(copy).toHaveCount(0);
  await send('nv config apply');
  await expect(copy).toHaveText('复制复盘摘要');
  expect(await copied()).toBeNull();
  await input.fill('private draft');
  await copy.click();
  await expect(input).toHaveValue('private draft');
  await expect(page.locator('#simDebrief')).toContainText('复盘摘要已复制');
  const link = new URL('/?lang=zh&lab=case-v1-02', page.url()).href;
  const text = (await copied())!;
  expect(text.split('\n')).toEqual(['DataHall · GB300 · 第 02 题', await page.locator('#simReview').innerText(),
    expect.stringMatching(/BGP 会话已建立.*spine01.*10\.255\.1\.1\/32.*ping 往返成功.*本地 AS 号/), link]);
  expect(text).not.toMatch(/private|layout|nv set|nv config|cumulus@/);
  await page.locator('#simCopyCase').click();
  await expect(page.locator('#simShare')).toContainText('链接已复制');
  expect(await copied()).toBe(link);
  await page.locator('#simNext').click();
  await expect(page.locator('#simDebrief')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('manual debrief selection disappears when a repair regresses or restarts', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-07');
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
  const input = page.locator('#simInput');
  for (const line of ['nv set vrf default router bgp neighbor swp3 remote-as external', 'nv config apply']){
    await input.fill(line);
    await input.press('Enter');
  }
  await page.getByRole('button', {name: 'Copy debrief'}).click();
  const field = page.locator('#simDebriefText');
  await expect(field).toHaveValue(/Case 07\n.*no BGP neighbor.*\n.*return route.*\n.*lab=case-v1-07$/);
  await field.click();
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(await field.inputValue());
  await page.locator('[data-link="leaf01:swp3"]').press('Enter');
  await expect(page.locator('#simReview, #simDebrief')).toHaveCount(0);
  await page.locator('#simReconnect').click();
  await expect(page.locator('#simCopyDebrief')).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.locator('#simRestart').click();
  await expect(page.locator('#simDebrief')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('challenge hints reveal one step at a time without editing the terminal or sharing progress', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-18');
  const url = page.url(), input = page.locator('#simInput'), log = page.locator('#simOut');
  const toggle = page.locator('#simHints > button'), steps = page.locator('#simHintSteps');
  const explain = steps.locator('button[aria-controls="simHintReading"]'), reading = page.locator('#simHintReading');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(steps).toBeEmpty();
  const before = await log.innerText();
  await input.fill('draft');
  await toggle.press('Enter');
  await expect(steps).toContainText('leaf01 port swp3');
  await expect(steps).toContainText('10.255.1.1/32 on spine01');
  await expect(reading).toBeEmpty();
  await explain.press('Space');
  await expect(explain).toHaveAttribute('aria-expanded', 'true');
  await expect(reading).toContainText('Bad peer AS');
  await expect(reading.locator('button')).toHaveText(['Check neighbor on leaf01 swp3', 'Check neighbor on spine01 swp1']);
  await expect(steps).not.toContainText(/nv set|nv unset|nv config|fabric\.txt/);
  await expect(page.locator('#simFill, #simReview, #simChecks')).toHaveCount(0);
  await expect(input).toHaveValue('draft');
  expect(await log.innerText()).toBe(before);
  expect(page.url()).toBe(url);
  await explain.click();
  await expect(reading).toBeEmpty();
  await explain.click();
  await toggle.click();
  await expect(steps).toBeEmpty();
  await toggle.click();
  await expect(reading).toBeEmpty();
  await explain.click();
  await page.locator('#simRestart').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(steps).toBeEmpty();
  await toggle.click();
  await explain.click();
  await page.locator('#simNext').click();
  await expect(steps).toBeEmpty();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(errors).toEqual([]);
});

test('Chinese hints follow link and configuration changes and close after a repair', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-02');
  const input = page.locator('#simInput'), reading = page.locator('#simHintReading');
  await page.getByRole('button', {name: '查看提示', exact: true}).click();
  await page.locator('#simProbe button').first().click();
  await expect(page.locator('#simOut')).toContainText(/tx-prefix +0/);
  await page.getByRole('button', {name: '如何解读输出'}).click();
  await expect(reading).toContainText('tx-prefix 为 0');
  const address = reading.getByRole('button', {name: '查看 leaf01 的环回地址'});
  const bgp = reading.getByRole('button', {name: '查 leaf01 的 BGP 路由 · 10.255.1.1/32'});
  await address.click();
  await expect(page.locator('#simOut')).toContainText(/10\.255\.1\.1\/32\s+127\.0\.0\.1\/8/);
  await bgp.click();
  await expect(page.locator('#simOut')).toContainText('这张表里没有路由 10.255.1.1/32');
  const link = page.locator('[data-link="leaf01:swp3"]');
  await link.press('Enter');
  await expect(reading).toContainText('Interface down');
  await expect(address).toHaveCount(0);
  await expect(bgp).toHaveCount(0);
  await link.press('Enter');
  await expect(bgp).toBeVisible();
  await expect(reading).toContainText('tx-prefix 为 0');
  await input.fill('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
  await input.press('Enter');
  await expect(reading).toContainText('tx-prefix 为 0');
  await input.fill('nv config apply');
  await input.press('Enter');
  await expect(page.locator('#simReview')).toBeVisible();
  await expect(page.locator('#simHints')).toHaveCount(0);
  await link.press('Enter');
  await expect(page.locator('#simHints > button')).toHaveAttribute('aria-expanded', 'false');
  await expect(reading).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('return route hints check the planned leaf prefix while an address repair is staged', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-19');
  const url = page.url(), input = page.locator('#simInput'), log = page.locator('#simOut');
  const steps = page.locator('#simHintSteps'), reading = page.locator('#simHintReading');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const prefix = '10.255.1.4/32';
  await send('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
  await send('nv unset interface lo ip address');
  await send('nv config apply');
  await send('nv set interface lo ip address ' + prefix);
  await input.fill('leaf draft');
  await page.locator('[data-sim-node="spine02"]').click();
  await input.fill('spine draft');
  const before = await log.innerText();
  await page.getByRole('button', {name: 'Show hint', exact: true}).click();
  await expect(reading).toBeEmpty();
  await expect(steps).not.toContainText('Check loopback');
  await page.getByRole('button', {name: 'How to read the output'}).click();
  await expect(reading).toContainText('tx-prefix counts all routes');
  await expect(reading).not.toContainText(/nv set|nv config|fabric\.txt/);
  expect(await log.innerText()).toBe(before);
  await reading.getByRole('button', {name: 'Check loopback on leaf04'}).press('Enter');
  await expect(page.locator('#sim')).toHaveAttribute('data-node', 'leaf04');
  await expect(input).toHaveValue('leaf draft');
  await expect(log).toContainText(/nv show interface lo ip address\s+-+\s+127\.0\.0\.1\/8/);
  await reading.getByRole('button', {name: 'BGP on leaf04 · ' + prefix}).click();
  const command = 'nv show vrf default router bgp address-family ipv4-unicast route ' + prefix;
  await expect(log).toContainText(command);
  await expect(log).toContainText('no route ' + prefix + ' in this table');
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await expect(page.locator('#simReview, #simChecks, #simFill')).toHaveCount(0);
  await expect(input).toHaveValue('leaf draft');
  await input.press('ArrowUp');
  await expect(input).toHaveValue(command);
  await input.press('ArrowDown');
  await expect(input).toHaveValue('leaf draft');
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(page.locator('#simHints')).toHaveCount(0);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
  await send(command);
  await expect(log).toContainText(/1 +incomplete +on +32768 +0 [\s\S]*\*v/);
  await page.locator('[data-sim-node="spine02"]').click();
  await expect(input).toHaveValue('spine draft');
  expect(page.url()).toBe(url);
  expect(errors).toEqual([]);
});

for (const {lang, id, leaf, spine, prefix} of [
  {lang: 'zh', id: '02', leaf: 'leaf01', spine: 'spine01', prefix: '10.255.2.1/32'},
  {lang: 'en', id: '19', leaf: 'leaf04', spine: 'spine02', prefix: '10.255.2.2/32'},
]){
  test(`forward path hints check the leaf route and spine loopback without applying edits in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=case-v1-${id}`);
    const url = page.url(), sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const steps = page.locator('#simHintSteps'), reading = page.locator('#simHintReading');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const redistribute = 'vrf default router bgp address-family ipv4-unicast redistribute connected';
    const missingAddress = id === '19';
    await page.locator(`[data-sim-node="${spine}"]`).click();
    await send('nv unset ' + (missingAddress ? 'interface lo ip address' : redistribute));
    await send('nv config apply');
    await send('nv set ' + (missingAddress ? 'interface lo ip address ' + prefix : redistribute));
    await input.fill('spine draft');
    await page.locator(`[data-sim-node="${leaf}"]`).click();
    await send('nv set ' + redistribute);
    await send('nv config apply');
    await input.fill('leaf draft');
    await page.locator('#simProbe button').nth(1).click();
    await expect(log).toContainText('ResolvedViaIntf');
    const before = await log.innerText();
    await page.locator('#simHints > button').click();
    await expect(steps).not.toContainText(prefix);
    await expect(reading).toBeEmpty();
    await steps.locator('button[aria-controls="simHintReading"]').click();
    await expect(reading).toContainText(lang === 'zh' ? '回程路由已存在' : 'The return route is present');
    await expect(reading).not.toContainText(/nv set|nv config|fabric\.txt/);
    expect(await log.innerText()).toBe(before);
    const route = lang === 'zh' ? `查 ${leaf} 的去程路由 · ${prefix}` : `Route on ${leaf} · ${prefix}`;
    await reading.getByRole('button', {name: route}).press('Enter');
    await expect(sim).toHaveAttribute('data-node', leaf);
    await expect(input).toHaveValue('leaf draft');
    await expect(log).toContainText('nv show vrf default router rib ipv4 route ' + prefix);
    await expect(log).toContainText((lang === 'zh' ? '没有路由 ' : 'no route ') + prefix);
    await reading.getByRole('button', {name: lang === 'zh' ? `查看 ${spine} 的环回地址` : `Check loopback on ${spine}`}).click();
    await expect(sim).toHaveAttribute('data-node', spine);
    await expect(input).toHaveValue('spine draft');
    if (missingAddress) await expect(log).toContainText(/nv show interface lo ip address\s+-+\s+127\.0\.0\.1\/8/);
    else await expect(log).toContainText(prefix + ' 127.0.0.1/8');
    await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
    await expect(page.locator('#simReview, #simFill, #simChecks')).toHaveCount(0);
    expect(page.url()).toBe(url);
    await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
    await expect(page.locator('#simHints')).toHaveCount(0);
    await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
    expect(errors).toEqual([]);
  });
}

test('terminal drafts and history stay with each device across checks and shortcuts', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-18');
  const input = page.locator('#simInput'), log = page.locator('#simOut');
  const probes = page.locator('#simProbe button');
  const leaf = page.locator('[data-sim-node="leaf01"]'), spine = page.locator('[data-sim-node="spine01"]');
  const leafDraft = 'nv set vrf default router bgp neighbor swp3 remote-as external';
  await input.fill(leafDraft);
  await probes.nth(1).click();
  await expect(input).toHaveValue('');
  await expect(log).toContainText('no route');
  await input.fill('nv sh');
  await input.press('Tab');
  await expect(input).toHaveValue('nv show ');
  await probes.first().click();
  await expect(log).toContainText('Bad peer AS');
  await expect(input).toHaveValue(leafDraft);
  await expect(page.locator('#simDiscard')).toHaveCount(0);
  await input.press('ArrowUp');
  await expect(input).toHaveValue(/bgp neighbor swp3$/);
  await spine.press('Enter');
  await expect(input).toHaveValue('nv show ');
  await input.press('ArrowUp');
  await expect(input).toHaveValue(/rib ipv4 route 10\.255\.1\.1\/32$/);
  await probes.last().click();
  await expect(log).toContainText('ping spine01');
  await expect(input).toHaveValue(/bgp neighbor swp3$/);
  await input.press('ArrowDown');
  await expect(input).toHaveValue(leafDraft);
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await input.fill('ping spine01');
  await page.locator('.sim-pending button', {hasText: 'nv config diff'}).click();
  await expect(log).toContainText('+ ' + leafDraft);
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(page.locator('#simReview')).toBeVisible();
  await expect(input).toHaveValue('ping spine01');
  await spine.click();
  await input.press('ArrowDown');
  await expect(input).toHaveValue('nv show ');
  await page.locator('#simTry button', {hasText: 'nv show interface'}).click();
  await expect(input).toHaveValue('nv show ');
  await leaf.click();
  await expect(input).toHaveValue('ping spine01');
  await input.press('Enter');
  await expect(log).toContainText('3 received');
  await expect(input).toHaveValue('');
  expect(errors).toEqual([]);
});

test('guided fill names the draft it replaces, exercise boundaries clear all device inputs and closing keeps them', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=repair');
  const input = page.locator('#simInput'), spine = page.locator('[data-sim-node="spine01"]');
  const leaf = page.locator('[data-sim-node="leaf01"]');
  await input.fill('leaf draft');
  await spine.click();
  await input.fill('spine draft');
  await page.locator('#sim details summary').click();
  await expect(page.locator('#simFill')).toHaveText('替换 leaf01 的草稿');
  await page.locator('#simFill').click();
  await expect(input).toHaveValue(await page.locator('#sim details code').innerText());
  await spine.click();
  await expect(input).toHaveValue('spine draft');
  await page.locator('#simRestart').click();
  await expect(input).toHaveValue('');
  await spine.click();
  await expect(input).toHaveValue('');
  await input.fill('mode draft');
  await page.locator('#simMode').selectOption('challenge');
  await spine.click();
  await expect(input).toHaveValue('');
  await input.fill('case draft');
  await page.locator('#simNext').click();
  await spine.click();
  await expect(input).toHaveValue('');
  await leaf.click();
  await input.fill('session draft');
  await page.locator('#simClose').click();
  await expect(page.locator('#sim')).toHaveCount(0);
  await page.locator('#practiceOpen').click();
  await expect(input).toHaveValue('session draft');
  await expect(page.locator('#simMode')).toHaveValue('challenge');
  // Only a reload ends the session
  await page.reload();
  await page.locator('#practiceOpen').click();
  await expect(input).toHaveValue('');
  await expect(page.locator('#simMode')).toHaveValue('ready');
  expect(errors).toEqual([]);
});

test('closing the practice lab keeps configuration, cut links, scrollback and the case until Restart', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=evpn');
  const sim = page.locator('#sim'), input = page.locator('#simInput'), out = page.locator('#simOut'), goal = page.locator('#simGoal');
  await page.locator('#simEvpnNext').click();
  await expect(goal).toContainText('Case 2 of 5');
  await page.locator('[data-sim-node="leaf01"]').click();
  await input.fill('nv set router bgp autonomous-system 65199'); await input.press('Enter');
  await input.fill('nv config apply'); await input.press('Enter');
  await page.locator('.sim-link').first().click();
  await expect(sim).toHaveAttribute('data-links-down', '1');
  await input.fill('half typed');
  await page.locator('#simClose').click();
  await expect(sim).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('lab')).toBe(false);
  await page.locator('#practiceOpen').click();
  await expect(page.locator('#simMode')).toHaveValue('evpn');
  await expect(goal).toContainText('Case 2 of 5');
  await expect(sim).toHaveAttribute('data-node', 'leaf01');
  await expect(sim).toHaveAttribute('data-links-down', '1');
  await expect(out).toContainText('nv set router bgp autonomous-system 65199');
  await expect(input).toHaveValue('half typed');
  await input.fill('nv show router bgp'); await input.press('Enter');
  await expect(out).toContainText('65199');
  await page.locator('#simRestart').click();
  await expect(sim).toHaveAttribute('data-links-down', '0');
  await expect(goal).toContainText('Case 2 of 5');
  await expect(input).toHaveValue('');
  expect(errors).toEqual([]);
});

test('resume buttons distinguish drafts from staged changes and only act on the selected device', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab');
  const input = page.locator('#simInput'), log = page.locator('#simOut');
  const group = page.getByRole('group', {name: 'Resume work'});
  const leaf = group.locator('[data-resume="leaf01"]'), spine = group.locator('[data-resume="spine01"]');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await expect(group).toHaveCount(0);
  await send('hostname');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('hostname');
  await expect(group).toHaveCount(0);
  await input.fill('   ');
  await expect(group).toHaveCount(0);
  await send('nv unset interface swp1');
  await expect(leaf).toContainText('Staged');
  await expect(leaf).not.toContainText('Draft');
  await input.fill('private leaf draft');
  await expect(leaf).toContainText('Draft');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('nv unset interface swp1');
  const before = await log.innerText();
  await page.locator('[data-sim-node="spine01"]').click();
  await send('nv unset interface swp2');
  await expect(spine).toContainText('Staged');
  await expect(group.getByRole('button')).toHaveCount(2);
  await expect(group).not.toContainText(/private|nv unset|swp1|swp2/);
  await leaf.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('private leaf draft');
  await expect(leaf).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#simPrompt')).toContainText('leaf01');
  expect(await log.innerText()).toBe(before);
  await page.locator('#simDiscard').click();
  await expect(leaf).not.toContainText('Staged');
  await expect(leaf).toContainText('Draft');
  await expect(spine).toContainText('Staged');
  await spine.click();
  await expect(input).toHaveValue('');
  await expect(spine).toHaveAttribute('aria-current', 'true');
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(spine).toHaveCount(0);
  await leaf.click();
  await expect(input).toHaveValue('private leaf draft');
  await input.fill('');
  await expect(group).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a host draft can be resumed by keyboard and unfinished work resets with the challenge', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-18');
  const input = page.locator('#simInput'), group = page.getByRole('group', {name: '继续操作'});
  const host = page.locator('.sim-node.host').first();
  const name = (await host.getAttribute('data-sim-node'))!;
  await host.click();
  await input.fill('ip route');
  await page.locator('#simProbe button').first().click();
  await input.fill('nv unset interface swp1');
  await input.press('Enter');
  await expect(group.locator('[data-resume="leaf01"]')).toContainText('待应用');
  const resume = group.locator(`[data-resume="${name}"]`);
  await expect(resume).toContainText('草稿');
  await expect(group).not.toContainText(/ip route|nv unset/);
  await resume.press('Space');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('ip route');
  await expect(page.locator('#simPrompt')).toContainText('ubuntu@' + name);
  await expect(page.locator('#simDiscard')).toHaveCount(0);
  await page.locator('#simRestart').click();
  await expect(group).toHaveCount(0);
  await input.fill('unfinished');
  await expect(group).toBeVisible();
  await page.locator('#simNext').click();
  await expect(group).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('review staged changes from a host and return to each switch without running commands', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-18');
  const input = page.locator('#simInput'), log = page.locator('#simOut');
  const toggle = page.locator('#simReviewChanges'), view = page.locator('#simStagedDiffs');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const peer = 'nv set vrf default router bgp neighbor swp3 remote-as ';
  await input.fill('private draft');
  await expect(toggle).toHaveCount(0);
  await send(peer + 'external');
  await input.fill('leaf draft');
  const leafLog = await log.innerText();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(view).toBeEmpty();
  await page.locator('[data-sim-node="spine01"]').click();
  await send('nv uns vrf def router bgp nei swp2');
  await input.fill('spine draft');
  await page.locator('.sim-node.host').first().click();
  await input.fill('host draft');
  const hostLog = await log.innerText(), url = page.url();
  await toggle.press('Enter');
  await expect(view).toBeVisible();
  await expect(view.locator('[data-diff-switch]')).toHaveCount(2);
  await expect(view).not.toContainText(/draft$|private|leaf draft|spine draft|host draft|fabric\.txt|nv config apply/i);
  await expect(view.locator('[data-diff-switch="leaf01"] code')).toHaveText(['- ' + peer + '65201', '+ ' + peer + 'external']);
  await expect(view.locator('[data-diff-switch="spine01"] code')).toHaveText('- nv set vrf default router bgp neighbor swp2 remote-as external');
  expect(await log.innerText()).toBe(hostLog);
  await expect(input).toHaveValue('host draft');
  await expect(page.locator('#simDiscard')).toHaveCount(0);
  await view.getByRole('button', {name: 'Open leaf01 terminal'}).press('Space');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('leaf draft');
  expect(await log.innerText()).toBe(leafLog);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(view.locator('[data-diff-switch]')).toHaveCount(1);
  await expect(view).not.toContainText('leaf01');
  await expect(input).toHaveValue('leaf draft');
  await view.getByRole('button', {name: 'Open spine01 terminal'}).click();
  await expect(input).toHaveValue('spine draft');
  await page.locator('#simDiscard').click();
  await expect(toggle).toHaveCount(0);
  await expect(input).toHaveValue('spine draft');
  expect(page.url()).toBe(url);
  expect(errors).toEqual([]);
});

test('the Chinese staged review updates live, collapses on request and resets with the lab', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh' + HALL);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  const input = page.locator('#simInput'), view = page.locator('#simStagedDiffs');
  const toggle = page.locator('#simReviewChanges');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('nv set router bgp autonomous-system 65300');
  await page.getByRole('button', {name: '核对待应用配置'}).click();
  await expect(view).toContainText('不含草稿');
  await expect(view.locator('[data-change="+"]')).toContainText('65300');
  await expect(view.locator('[data-change="-"]')).toContainText('65101');
  await send('nv set router bgp autonomous-system 65301');
  await expect(view).toContainText('65301');
  await expect(view).not.toContainText('65300');
  await page.getByRole('button', {name: '收起配置差异'}).click();
  await expect(view).toBeEmpty();
  await toggle.click();
  await send('nv set router bgp autonomous-system 65101');
  await expect(toggle).toHaveCount(0);
  await page.locator('#simMode').selectOption('empty');
  await page.locator('#simTry button', {hasText: 'nv config patch'}).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(view.getByRole('button', {name: '返回 leaf01 终端'})).toHaveAttribute('aria-current', 'true');
  await expect(view.locator('[data-change="-"]')).toHaveCount(0);
  expect(await view.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#simRestart').click();
  await expect(view).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('BGP preview follows cables and staged edits without completing a challenge or changing the terminal', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-07');
  const input = page.locator('#simInput'), log = page.locator('#simOut'), goal = page.locator('#simGoal');
  const preview = page.locator('#simPreviewSessions'), changes = page.locator('#simSessionChanges');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const restore = 'nv set vrf default router bgp neighbor swp3 remote-as external';
  const url = page.url();
  await input.fill(restore);
  await expect(preview).toHaveCount(0);
  await input.press('Enter');
  await input.fill('private draft');
  const before = await log.innerText();
  await expect(preview).toHaveAttribute('aria-expanded', 'false');
  await expect(changes).toBeEmpty();
  await preview.press('Enter');
  await expect(changes).toContainText('only leaf01');
  await expect(changes.locator('thead th')).toHaveText(['Check', 'Current', 'Projected']);
  await expect(changes.locator('tbody td')).toHaveText(['missing', 'learned', 'failed', 'passed']);
  await expect(changes.locator('[data-session-change="up"] code')).toHaveText('leaf01 swp3 ↔ spine01 swp1');
  await expect(changes).not.toContainText('private draft');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await expect(page.locator('#simReview, #simDebrief, #simChecks')).toHaveCount(0);
  expect(await log.innerText()).toBe(before);
  expect(page.url()).toBe(url);
  await expect(input).toHaveValue('private draft');
  await input.press('ArrowUp');
  await expect(input).toHaveValue(restore);
  await input.press('ArrowDown');
  await expect(input).toHaveValue('private draft');
  const link = page.locator('[data-link="leaf01:swp3"]');
  await link.press('Enter');
  await expect(changes).toContainText('No BGP sessions');
  await expect(changes.locator('tbody td')).toHaveText(['missing', 'missing', 'failed', 'failed']);
  await link.press('Enter');
  await expect(changes.locator('[data-session-change="up"]')).toHaveCount(1);
  await send('nv unset interface swp4');
  await expect(changes.locator('[data-session-change="down"] code')).toHaveText('leaf01 swp4 ↔ spine02 swp1');
  await expect(changes.locator('[data-session-change]')).toHaveCount(2);
  await send('nv set interface swp4');
  await expect(changes.locator('[data-session-change]')).toHaveCount(1);
  await preview.click();
  await expect(changes).toBeEmpty();
  await preview.click();
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(changes).toHaveCount(0);
  await expect(goal).toHaveAttribute('data-complete', 'true');
  expect(errors).toEqual([]);
});

test('Chinese preview isolates a switch from staged peer edits and resets on navigation and discard', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh' + HALL);
  await openMode(page, 'design');
  await page.locator('#simOpen').click();
  const input = page.locator('#simInput'), sim = page.locator('#sim');
  const preview = page.locator('#simPreviewSessions'), changes = page.locator('#simSessionChanges');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected');
  await page.getByRole('button', {name: '预览 BGP 会话'}).click();
  await expect(changes).toContainText('路由和连通性仍可能变化');
  await expect(changes.locator('table')).toHaveCount(0);
  await page.locator('[data-sim-node="spine01"]').click();
  await expect(preview).toHaveCount(0);
  await send('nv unset interface swp1');
  await preview.click();
  await expect(changes).toContainText('预计中断');
  await expect(changes.locator('code')).toHaveText('spine01 swp1 ↔ leaf01 swp3');
  await expect(sim).toHaveAttribute('data-sessions', '16');
  await page.locator('[data-resume="leaf01"]').click();
  await expect(preview).toHaveAttribute('aria-expanded', 'false');
  await preview.click();
  await expect(changes).toContainText('会话状态不变');
  await expect(changes.locator('code')).toHaveCount(0);
  await page.locator('#simDiscard').click();
  await expect(preview).toHaveCount(0);
  await page.locator('[data-resume="spine01"]').click();
  await preview.click();
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(sim).toHaveAttribute('data-sessions', '14');
  await send('nv set interface swp1');
  await preview.click();
  await expect(changes).toContainText('预计建立');
  await page.locator('#simRestart').click();
  await expect(changes).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('connectivity preview shows a route-only repair without grading staged changes', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-02');
  const input = page.locator('#simInput'), table = page.locator('#simConnectivity');
  await input.fill('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
  await input.press('Enter');
  await page.getByRole('button', {name: '预览 BGP 和连通性'}).click();
  await expect(page.locator('#simSessionChanges')).toContainText('预计 BGP 会话状态不变。');
  await expect(table.locator('thead th')).toHaveText(['检查项', '当前', '预计']);
  await expect(table.locator('tbody th')).toHaveText(['回程路由 · spine01 · 10.255.1.1/32', 'Ping · leaf01 → spine01']);
  await expect(table.locator('tbody td')).toHaveText(['缺失', '已学习', '不通', '通']);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await expect(page.locator('#simReview, #simDebrief, #simChecks')).toHaveCount(0);
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(table).toHaveCount(0);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
  expect(errors).toEqual([]);
});

test('local AS preview explains a working ping without revealing the challenge answer', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-18');
  const input = page.locator('#simInput'), table = page.locator('#simConnectivity');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await page.locator('[data-sim-node="spine01"]').click();
  await send('nv set router bgp autonomous-system 65201');
  await page.locator('#simPreviewSessions').click();
  const row = table.locator('[data-local-as="spine01"]');
  await expect(table.locator('tbody td')).toHaveText(['missing', 'learned', 'failed', 'passed', '65200', '65201']);
  await expect(row.locator('th')).toHaveText('Local AS · spine01 (plan 65200)');
  await expect(row.locator('[data-pass=false]')).toHaveText('65201');
  await expect(table.locator('caption')).toContainText('Both local AS numbers must match the plan');
  await expect(table).not.toContainText('nv set');
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await send('nv config apply');
  await expect(table).toHaveCount(0);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await send('nv set router bgp autonomous-system 65200');
  await page.locator('#simPreviewSessions').click();
  await expect(row.locator('td')).toHaveText(['65201', '65200']);
  await expect(row.locator('[data-pass=true]')).toHaveText('65200');
  await expect(page.locator('#simReview, #simDebrief, #simChecks')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Chinese local AS preview marks a missing value and hides the row once it matches', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-02');
  const input = page.locator('#simInput'), table = page.locator('#simConnectivity');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
  await send('nv unset router bgp autonomous-system');
  await page.locator('#simPreviewSessions').click();
  const row = table.locator('[data-local-as="leaf01"]');
  await expect(row.locator('th')).toHaveText('本地 AS 号 · leaf01（规划值 65101）');
  await expect(row.locator('td')).toHaveText(['65101', '未配置']);
  await expect(table.locator('caption')).toContainText('两端的本地 AS 号也必须符合规划');
  await send('nv set router bgp autonomous-system 65101');
  await expect(table.locator('[data-local-as]')).toHaveCount(0);
  await expect(table.locator('caption')).toHaveText('只有已应用的配置参与判题。');
  await expect(table.locator('tbody td')).toHaveText(['缺失', '已学习', '不通', '通']);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  expect(errors).toEqual([]);
});

test('challenge AS checks inspect the applied endpoints on demand and preserve both terminals', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-22');
  const url = page.url(), sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
  const toggle = page.locator('#simHints > button'), steps = page.locator('#simHintSteps');
  const leaf = steps.getByRole('button', {name: 'Check AS on leaf04'});
  const spine = steps.getByRole('button', {name: 'Check AS on spine02'});
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('nv set vrf default router bgp neighbor swp4 remote-as external');
  await input.fill('leaf draft');
  await page.locator('[data-sim-node="spine02"]').click();
  await send('nv set router bgp autonomous-system 65201');
  await toggle.click();
  await expect(spine).toHaveCount(0);
  await toggle.click();
  await send('nv config apply');
  await send('nv set router bgp autonomous-system 65200');
  await input.fill('spine draft');
  await expect(steps).toBeEmpty();
  const before = await log.innerText();
  await toggle.press('Enter');
  await expect(steps).toContainText('nv show router bgp');
  await expect(steps).not.toContainText(/65104|65200|nv set|nv config/);
  expect(await log.innerText()).toBe(before);

  await leaf.press('Enter');
  await expect(sim).toHaveAttribute('data-node', 'leaf04');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('leaf draft');
  await expect(log).toContainText('nv show router bgp');
  await expect(log).toContainText(/autonomous-system +65104 +65104/);
  await input.press('ArrowUp');
  await expect(input).toHaveValue('nv show router bgp');
  await spine.click();
  await expect(sim).toHaveAttribute('data-node', 'spine02');
  await expect(input).toHaveValue('spine draft');
  await expect(log).toContainText(/autonomous-system +65201 +65201/);
  await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
  await steps.getByRole('button', {name: 'How to read the output'}).click();
  await expect(page.locator('#simHintReading')).toContainText(/65104.*65200/);
  await expect(page.locator('#simReview, #simFill, #simChecks')).toHaveCount(0);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  expect(page.url()).toBe(url);

  const apply = page.locator('.sim-pending button', {hasText: 'nv config apply'});
  await apply.click();
  await expect(spine).toHaveCount(0);
  await expect(page.locator('#simHintReading')).toContainText('Bad peer AS');
  await page.locator('[data-sim-node="leaf04"]').click();
  await input.press('ArrowDown');
  await expect(input).toHaveValue('leaf draft');
  await apply.click();
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
  expect(errors).toEqual([]);
});

test('guided AS hints explain an unset value and return to the original exercise after restoration', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=missing-route');
  const input = page.locator('#simInput'), log = page.locator('#simOut');
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await send('nv unset router bgp autonomous-system');
  await send('nv config apply');
  await page.getByRole('button', {name: '查看提示', exact: true}).click();
  await expect(page.locator('#simHintSteps')).toContainText('空白表示未配置本地 AS 号');
  await page.getByRole('button', {name: '查看 spine01 的 AS 号'}).click();
  await expect(log).toContainText(/autonomous-system +65200 +65200/);
  await page.getByRole('button', {name: '查看 leaf01 的 AS 号'}).click();
  await expect(log).toContainText(/state +disabled +disabled/);
  await expect(log).toContainText(/autonomous-system\s+router-id/);
  await page.getByRole('button', {name: '如何解读输出'}).click();
  await expect(page.locator('#simHintReading')).toContainText(/65101.*65200/);
  await send('nv set router bgp autonomous-system 65101');
  await send('nv config apply');
  await expect(page.locator('#simHints')).toHaveCount(0);
  await page.locator('#sim details summary').click();
  await expect(page.locator('#sim details code')).toContainText('redistribute connected');
  expect(errors).toEqual([]);
});

for (const lang of ['en', 'zh']){
  test(`waiting peer check reads the applied spine neighbor and preserves staged repairs in ${lang}`, async ({page}) => {
    const errors = await openApp(page, `/?lang=${lang}&lab=case-v1-15`);
    const url = page.url(), sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
    const steps = page.locator('#simHintSteps'), reading = page.locator('#simHintReading');
    const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
    const peer = 'vrf default router bgp neighbor swp2';
    const missing = lang === 'zh' ? 'router bgp autonomous-system' : peer;
    await send('nv set vrf default router bgp neighbor swp4 remote-as external');
    await input.fill('leaf draft');
    await page.locator('[data-sim-node="spine02"]').click();
    await send('nv unset ' + missing);
    await send('nv config apply');
    await send('nv set ' + missing + (lang === 'zh' ? ' 65200' : ' remote-as external'));
    await input.fill('spine draft');
    await page.locator('#simProbe button').first().click();
    await expect(log).toContainText('Waiting for peer');
    await expect(input).toHaveValue('leaf draft');
    const before = await log.innerText();
    await page.locator('#simHints > button').click();
    await expect(steps).not.toContainText('Waiting for peer');
    await expect(reading).toBeEmpty();
    await steps.locator('button[aria-controls="simHintReading"]').click();
    await expect(reading).toContainText(/Waiting for peer.*session-state.*idle.*last-reset-reason/);
    const probe = reading.locator('button');
    await expect(probe).toHaveText([lang === 'zh' ? '查看 spine02 swp2 的邻居' : 'Check neighbor on spine02 swp2']);
    expect(await log.innerText()).toBe(before);
    await probe.press('Enter');
    await expect(sim).toHaveAttribute('data-node', 'spine02');
    await expect(log).toContainText('nv show ' + peer);
    if (lang === 'zh'){
      await expect(log).toContainText(/session-state +idle[\s\S]*last-reset-reason +No local AS/);
      await expect(steps.getByRole('button', {name: '查看 spine02 的 AS 号'})).toBeVisible();
    } else {
      await expect(log).toContainText('no BGP neighbor is configured on swp2');
      await expect(log).not.toContainText('session-state');
    }
    await expect(input).toHaveValue('spine draft');
    await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
    await expect(page.locator('#simReview, #simChecks, #simFill')).toHaveCount(0);
    expect(page.url()).toBe(url);
    const apply = page.locator('.sim-pending button', {hasText: 'nv config apply'});
    await apply.click();
    await expect(reading).toContainText('Bad peer AS');
    await expect(reading.locator('button')).toHaveCount(2);
    await page.locator('[data-sim-node="leaf02"]').click();
    await expect(input).toHaveValue('leaf draft');
    await apply.click();
    await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
    expect(errors).toEqual([]);
  });
}

test('interface checks distinguish an applied port shutdown from a staged change', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=case-v1-20');
  const url = page.url(), input = page.locator('#simInput'), log = page.locator('#simOut');
  const steps = page.locator('#simHintSteps'), reading = page.locator('#simHintReading');
  const leaf = reading.getByRole('button', {name: 'Check interface on leaf03 swp4'});
  const spine = reading.getByRole('button', {name: 'Check interface on spine02 swp3'});
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  await page.locator('[data-sim-node="spine02"]').click();
  await send('nv unset interface swp3');
  await send('nv config apply');
  await send('nv set interface swp3');
  await input.fill('spine draft');
  const before = await log.innerText();
  await page.getByRole('button', {name: 'Show hint', exact: true}).click();
  await expect(reading).toBeEmpty();
  await expect(steps).not.toContainText(/Interface down|admin-status|oper-status/);
  await page.getByRole('button', {name: 'How to read the output'}).click();
  await expect(reading).toContainText(/Interface down.*admin-status.*oper-status/);
  expect(await log.innerText()).toBe(before);
  await leaf.press('Enter');
  await expect(page.locator('#sim')).toHaveAttribute('data-node', 'leaf03');
  await expect(log).toContainText('nv show interface swp4 link');
  await expect(log).toContainText(/admin-status +up\s+oper-status +down/);
  await spine.click();
  await expect(page.locator('#sim')).toHaveAttribute('data-node', 'spine02');
  await expect(log).toContainText('nv show interface swp3 link');
  await expect(log).toContainText(/admin-status +down\s+oper-status +down/);
  await expect(input).toHaveValue('spine draft');
  await expect(page.locator('#simPending .sim-staged')).toHaveCount(1);
  await expect(page.locator('#simReview, #simFill, #simChecks')).toHaveCount(0);
  await page.locator('.sim-pending button', {hasText: 'nv config apply'}).click();
  await expect(leaf).toHaveCount(0);
  await expect(spine).toHaveCount(0);
  await expect(reading).toContainText('Bad peer AS');
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  expect(page.url()).toBe(url);
  expect(errors).toEqual([]);
});

test('neighbor checks follow the two live ports and keep staged edits separate from applied evidence', async ({page}) => {
  const errors = await openApp(page, '/?lang=zh&lab=case-v1-15');
  const sim = page.locator('#sim'), input = page.locator('#simInput'), log = page.locator('#simOut');
  const reading = page.locator('#simHintReading'), url = page.url();
  const leaf = reading.getByRole('button', {name: '查看 leaf02 swp4 的邻居'});
  const spine = reading.getByRole('button', {name: '查看 spine02 swp2 的邻居'});
  const send = async (line: string) => { await input.fill(line); await input.press('Enter'); };
  const setPeer = 'nv set vrf default router bgp neighbor ';
  await send(setPeer + 'swp4 remote-as external');
  await input.fill('leaf draft');
  await page.locator('[data-sim-node="spine02"]').click();
  await send(setPeer + 'swp2 remote-as 65300');
  await input.fill('spine draft');
  const before = await log.innerText();
  await page.getByRole('button', {name: '查看提示', exact: true}).click();
  await expect(reading).toBeEmpty();
  await expect(page.locator('#simHintSteps')).not.toContainText(/Bad peer AS|remote-as/);
  await page.getByRole('button', {name: '如何解读输出'}).click();
  await expect(reading).toContainText(/remote-as.*operational.*applied.*external/);
  expect(await log.innerText()).toBe(before);
  await leaf.press('Enter');
  await expect(sim).toHaveAttribute('data-node', 'leaf02');
  await expect(input).toHaveValue('leaf draft');
  await expect(log).toContainText('nv show vrf default router bgp neighbor swp4');
  await expect(log).toContainText(/remote-as +65200 +65201/);
  await spine.click();
  await expect(sim).toHaveAttribute('data-node', 'spine02');
  await expect(input).toHaveValue('spine draft');
  await expect(log).toContainText('nv show vrf default router bgp neighbor swp2');
  await expect(log).toContainText(/remote-as +65102 +external/);
  await expect(page.locator('#simPending .sim-staged')).toHaveCount(2);
  await expect(page.locator('#simReview, #simFill, #simChecks')).toHaveCount(0);
  expect(page.url()).toBe(url);

  const link = page.locator('[data-link="leaf02:swp4"]');
  await link.press('Enter');
  await expect(reading).toContainText('Interface down');
  await expect(leaf).toHaveCount(0);
  await expect(spine).toHaveCount(0);
  await reading.getByRole('button', {name: '查看 leaf02 swp4 的接口状态'}).click();
  await expect(log).toContainText('nv show interface swp4 link');
  await expect(log).toContainText(/admin-status +up\s+oper-status +down/);
  await expect(input).toHaveValue('leaf draft');
  await reading.getByRole('button', {name: '查看 spine02 swp2 的接口状态'}).click();
  await expect(log).toContainText('nv show interface swp2 link');
  await expect(log).toContainText(/admin-status +up\s+oper-status +down/);
  await expect(input).toHaveValue('spine draft');
  await link.press('Enter');
  await expect(reading).toContainText('Bad peer AS');
  const apply = page.locator('.sim-pending button', {hasText: 'nv config apply'});
  await apply.click();
  await leaf.click();
  await apply.click();
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'false');
  await spine.click();
  await expect(log).toContainText(/remote-as +65102 +65300/);
  await send(setPeer + 'swp2 remote-as external');
  await apply.click();
  await expect(page.locator('#simHints')).toHaveCount(0);
  await expect(page.locator('#simGoal')).toHaveAttribute('data-complete', 'true');
  expect(errors).toEqual([]);
});

test('RoCE exercise: finding the lossy spine and the uplink outside adaptive routing completes it', async ({page}) => {
  await openApp(page, '/?lang=en&lab=roce');
  const sim = page.locator('#sim'), input = page.locator('#simInput'), goal = page.locator('#simGoal');
  await expect(sim).toHaveAttribute('data-mode', 'roce');
  await expect(goal).toContainText('Case 1 of 5. 5/6 switches run lossless RoCE and 15/16 planned uplinks');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  const send = async (node: string, cmd: string) => {
    await page.locator(`[data-sim-node="${node}"]`).click();
    await input.fill(cmd); await input.press('Enter');
  };
  await send('spine02', 'nv show qos roce');
  await expect(page.locator('#simOut')).toContainText(/mode +lossy +lossy/);
  await send('spine02', 'nv set qos roce mode lossless');
  await send('spine02', 'nv config apply');
  await expect(goal).toContainText('6/6 switches');
  await send('leaf02', 'nv set interface swp3 router adaptive-routing state enabled');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await send('leaf02', 'nv config apply');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  await expect(goal).toContainText('All 6 switches run lossless RoCE');
  expect(new URL(page.url()).searchParams.get('lab')).toBe('roce');
  // The exercise leaves the BGP fabric alone
  await expect(sim).toHaveAttribute('data-sessions', '16');
  // Case 3 turns off adaptive routing switch-wide on spine01, which takes all four of its uplinks out
  await page.locator('#simRoceNext').click();
  await page.locator('#simRoceNext').click();
  await expect(goal).toContainText('Case 3 of 5');
  await expect(goal).toContainText('5/6 switches run lossless RoCE and 12/16 planned uplinks');
  await send('spine01', 'nv show router adaptive-routing');
  await expect(page.locator('#simOut')).toContainText(/state +disabled +disabled/);
  await send('spine01', 'nv set router adaptive-routing state enabled');
  await send('spine01', 'nv config apply');
  await send('leaf03', 'nv set qos roce mode lossless');
  await send('leaf03', 'nv config apply');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  await expect(goal).toContainText('Case 3 of 5 done');
  // Another exercise starts at its first case
  await page.locator('#simMode').selectOption('evpn');
  await expect(goal).toContainText('Case 1 of 5');
});

test('EVPN exercise: the overlay ping fails until both leaves map the VLAN to the same VNI', async ({page}) => {
  await openApp(page, '/?lang=en&lab=evpn');
  const sim = page.locator('#sim'), input = page.locator('#simInput'), goal = page.locator('#simGoal'), out = page.locator('#simOut');
  await expect(sim).toHaveAttribute('data-mode', 'evpn');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await page.locator('#simChecks button').first().click();
  await expect(sim).toHaveAttribute('data-node', 'r04c01n1');
  await expect(out).toContainText('3 packets transmitted, 0 received');
  await expect(out).toContainText('Destination Host Unreachable');
  await expect(goal).toContainText('Case 1 of 5');
  await page.locator('[data-sim-node="leaf02"]').click();
  await input.fill('nv show evpn vni'); await input.press('Enter');
  await expect(out).toContainText(/20 +1 +1 +0 +default +br_default +10/);
  await input.fill('nv set bridge domain br_default vlan 10 vni 10'); await input.press('Enter');
  await input.fill('nv config apply'); await input.press('Enter');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  await page.locator('#simChecks button').first().click();
  await expect(out).toContainText('3 packets transmitted, 3 received');
  // The next case is broken somewhere else: here leaf02 does not send EVPN routes to its spines
  await page.locator('#simEvpnNext').click();
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await expect(goal).toContainText('Case 2 of 5');
  await page.locator('[data-sim-node="leaf02"]').click();
  await input.fill('nv config patch /home/cumulus/datahall/evpn-practice.txt'); await input.press('Enter');
  await input.fill('nv config diff'); await input.press('Enter');
  await expect(out).toContainText('+ nv set vrf default router bgp neighbor swp3 address-family l2vpn-evpn state enabled');
  await input.fill('nv config apply'); await input.press('Enter');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  // Restart keeps the case
  await page.locator('#simRestart').click();
  await expect(goal).toContainText('Case 2 of 5');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  expect(new URL(page.url()).searchParams.get('lab')).toBe('evpn');
});

test('routed EVPN exercise: the hosts reach each other once the leaves agree on the layer-3 VNI and the SVI joins the VRF', async ({page}) => {
  const errors = await openApp(page, '/?lang=en&lab=evpn-l3');
  const sim = page.locator('#sim'), input = page.locator('#simInput'), goal = page.locator('#simGoal'), out = page.locator('#simOut');
  const send = async (node: string, cmd: string) => { await page.locator(`[data-sim-node="${node}"]`).click(); await input.fill(cmd); await input.press('Enter'); };
  await expect(sim).toHaveAttribute('data-mode', 'evpn-l3');
  await expect(page.locator('#simMode')).toHaveValue('evpn-l3');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await expect(goal).toContainText('Case 1 of 5');
  await expect(goal).toContainText('tenant VRF RED');
  await page.locator('#simChecks button').first().click();
  await expect(sim).toHaveAttribute('data-node', 'r04c01n1');
  await expect(out).toContainText('From 172.16.10.1 icmp_seq=1 Destination Net Unreachable');
  // The routes button shows the tenant table on each leaf
  await page.locator('#simChecks button', {hasText: 'RED routes on leaf01'}).click();
  await expect(out).toContainText(/172\.16\.10\.0\/24 +connected/);
  await send('leaf02', 'nv show vrf RED evpn');
  await expect(out).toContainText(/\[vni\] +4002 +4002/);
  await send('leaf02', 'nv set vrf RED evpn vni 4001');
  await send('leaf02', 'nv config apply');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  await send('r04c01n1', 'traceroute 172.16.20.12');
  await expect(out).toContainText(' 2  172.16.20.1 (172.16.20.1)');
  // The next case leaves leaf01's gateway in the default VRF
  await page.locator('#simEvpnNext').click();
  await expect(goal).toContainText('Case 2 of 5');
  await expect(goal).toHaveAttribute('data-complete', 'false');
  await send('leaf01', 'nv show vrf');
  await send('leaf01', 'nv config patch /home/cumulus/datahall/evpn-practice.txt');
  await send('leaf01', 'nv config diff');
  await expect(out).toContainText('+ nv set interface vlan10 vrf RED');
  await send('leaf01', 'nv config apply');
  await expect(goal).toHaveAttribute('data-complete', 'true');
  expect(new URL(page.url()).searchParams.get('lab')).toBe('evpn-l3');
  expect(errors).toEqual([]);
});

test('practice lab on a phone: the terminal is on screen when the lab opens, with the devices beside it', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openApp(page, '/?lang=en&lab');
  const input = page.locator('#simInput'), devices = page.locator('#simDevices');
  await expect(input).toBeInViewport({ratio: 1});
  await expect(page.locator('#simOut')).toBeInViewport({ratio: 1});
  // The topology comes after the terminal
  const top = (sel: string) => page.locator(sel).evaluate(e => e.getBoundingClientRect().top);
  expect(await top('#simTopology')).toBeGreaterThan(await top('#simInput'));
  await devices.locator('[data-device="spine01"]').click();
  await expect(page.locator('#sim')).toHaveAttribute('data-node', 'spine01');
  await expect(devices.locator('[data-device="spine01"]')).toHaveAttribute('aria-pressed', 'true');
  await input.fill('nv show vrf default router bgp neighbor'); await input.press('Enter');
  await expect(page.locator('#simOut')).toContainText('cumulus@spine01:mgmt:~$ nv show vrf default router bgp neighbor');
  await expect(page.locator('#simOut')).toContainText('swp1');
  // Wide screens keep the topology as the only device picker
  await page.setViewportSize({width: 1280, height: 720});
  await expect(devices).toBeHidden();
});
