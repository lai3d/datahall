import {afterEach, expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import {caseParam, readStarterCase, REDISTRIBUTE, repairLink, type Challenge} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {challengeHints, challengeReview, stagedChanges} from '../src/lab-review.ts';
import {buildSim, checkRepair, previewSwitch, run, solve, START} from '../src/lab-sim.ts';

const lab = starterLab(CAT, CABLES)!;
afterEach(() => setLang(DEFAULT_LANG));

it.each(['en', 'zh'])('only offers a debrief for verified starter repairs in %s', lang => {
  setLang(lang);
  const zh = lang === 'zh';
  for (let n = 1; n <= 24; n++){
    const id = String(n).padStart(2, '0');
    const challenge = readStarterCase(lab, caseParam(id))!;
    const {fault, target} = challenge;
    const {node, iface} = target.a;
    let sim = buildSim(lab, challenge);
    const check = () => checkRepair(sim, solve(sim, START), target);
    const send = (line: string) => { sim = run(sim, solve(sim, START), node, line, 700).next!; };
    expect(challengeReview(challenge, check(), {caseId: id})).toBeUndefined();
    send(fault === 'missing-route' ? 'nv set ' + REDISTRIBUTE : `nv set vrf default router bgp neighbor ${iface} remote-as external`);
    expect(challengeReview(challenge, check(), {caseId: id})).toBeUndefined();
    const path = previewSwitch(sim, solve(sim, START), START, node, target).connectivity!;
    expect(path.asMismatches).toEqual([]);
    expect(check()).toMatchObject(path.current);
    expect(check().complete).toBe(false);
    send('nv config apply');
    const checks = check();
    expect(checks).toMatchObject(path.projected);
    expect(challengeHints(target, checks)).toBeUndefined();
    const review = challengeReview(challenge, checks, {caseId: id})!;
    const summary = review.debrief!('https://example.test/?campaign=private&lab=challenge#layout=personal');
    const [title, cause, verification, link] = summary.split('\n');
    expect(title).toBe('DataHall · GB300 · ' + (zh ? `第 ${id} 题` : `Case ${id}`));
    expect(cause).toBe(review.cause);
    expect(cause).toContain(iface);
    expect(cause).toContain(fault === 'repair' ? (zh ? '缺少 BGP 邻居' : 'no BGP neighbor')
      : fault === 'as-mismatch' ? (zh ? '对端 AS' : 'remote AS') : (zh ? '没有发布直连路由' : 'did not advertise connected routes'));
    for (const part of [node, target.b.node, checks.prefix, 'BGP', zh ? 'ping 往返成功' : 'Ping from', zh ? '本地 AS 号' : 'local AS numbers']){
      expect(verification).toContain(part);
    }
    expect(link).toBe(`https://example.test/?lang=${lang}&lab=case-v1-${id}`);
    expect(summary).not.toMatch(/private|layout|nv set|nv config|cumulus@/);
    // A custom fabric can have the same device names, but it never supplies a case ID.
    expect(challengeReview(challenge, checks)).toEqual({cause, debrief: undefined});
  }
});

it.each(['en', 'zh'])('copies only verified blind diagnoses, evidence and clean random links in %s', lang => {
  setLang(lang);
  const zh = lang === 'zh';
  const target = repairLink(lab)!;
  const rounds: Challenge[] = [
    {mode: 'route-challenge', fault: 'forward-route', target},
    {mode: 'route-challenge', fault: 'missing-route', target},
    {mode: 'peer-challenge', fault: 'missing-peer', target},
    {mode: 'peer-challenge', fault: 'missing-local-as', target},
  ];
  const href = 'https://private:secret@example.test/editor/?campaign=private&lab=case-v1-02#layout=private';
  const labels = zh ? ['去程路由缺失', '回程路由缺失', '脊交换机缺少邻居', '脊交换机缺少本地 AS 号']
    : ['Missing forward route', 'Missing return route', 'Missing neighbor on the spine', 'Missing local AS on the spine'];
  for (const [i, round] of rounds.entries()){
    let sim = buildSim(lab, round);
    const checks = () => checkRepair(sim, solve(sim, START), target);
    const node = round.fault === 'missing-route' ? target.a.node : target.b.node;
    const send = (line: string) => { sim = run(sim, solve(sim, START), node, line, 700).next!; };
    const review = (diagnosis?: string, starter = true) => challengeReview(round, checks(), {starter, diagnosis});
    expect(review(round.fault)).toBeUndefined();
    send(round.fault === 'missing-peer' ? `nv set vrf default router bgp neighbor ${target.b.iface} remote-as external`
      : round.fault === 'missing-local-as' ? `nv set router bgp autonomous-system ${checks().spineAs}` : 'nv set ' + REDISTRIBUTE);
    expect(review(round.fault)).toBeUndefined();
    send('nv config apply');
    const link = `https://example.test/editor/?lang=${lang}&lab=${round.mode}`;
    const original = review()!;
    const without = original.debrief!(href).split('\n');
    expect(without).toHaveLength(6);
    expect(without[1]).toBe((zh ? '原始故障' : 'Original fault') + ' · ' + labels[i]);
    expect(without[2]).toBe(original.cause);
    expect(without[3]).toMatch(zh ? /BGP.*双向路由.*本地 AS.*ping 往返成功/ : /BGP.*Both routes.*local AS.*ping passed/);
    if (round.mode === 'peer-challenge') expect(without[3]).toContain(zh ? '全部计划' : 'All planned');
    expect(without[4]).toContain(zh ? '随机抽题' : 'random round');
    expect(without[5]).toBe(link);
    expect(without.join(' ')).not.toMatch(/private|secret|case-v1|campaign|layout|nv config|nv set|cumulus@/);
    const other = rounds.findIndex(r => r.mode === round.mode && r.fault !== round.fault);
    for (const guess of [i, other]){
      const result = review(rounds[guess].fault)!;
      const lines = result.debrief!(href).split('\n');
      expect(lines[1]).toContain(labels[guess]);
      expect(lines[1]).toContain(guess === i ? (zh ? '判断正确' : 'matched the fault') : (zh ? '判断与原始故障不符' : 'differed from'));
      expect(lines[1]).toContain(result.feedback);
      expect(lines.filter((_, n) => n !== 1)).toEqual(without);
    }
    expect(review('private draft')!.debrief!(href).split('\n')).toEqual(without);
    // Same switches on a custom plane must never expose names, ports, addresses or AS numbers.
    const custom = review(round.fault, false)!.debrief!(href);
    expect(custom).not.toMatch(/leaf01|spine01|swp|10\.255|65\d{3}|private|secret|layout|GB300/);
    expect(custom).toContain(['Network is unreachable', '100% packet loss', 'Waiting for peer', 'No local AS'][i]);
    expect(custom.split('\n').at(-1)).toBe(link);
    send('nv unset router bgp autonomous-system');
    send('nv config apply');
    expect(review(round.fault)).toBeUndefined();
  }
});

it.each(['en', 'zh'])('starts with the same inspection for each uplink and explains the actual evidence in %s', lang => {
  setLang(lang);
  const first = new Map<string, string>();
  for (let n = 1; n <= 24; n++){
    const challenge = readStarterCase(lab, caseParam(String(n).padStart(2, '0')))!;
    const {target, fault} = challenge;
    const sim = buildSim(lab, challenge);
    const checks = checkRepair(sim, solve(sim, START), target);
    const {inspect, explain, probes} = challengeHints(target, checks)!;
    if (fault === 'as-mismatch'){
      expect(probes).toMatchObject([target.a, target.b].map(({node, iface}) =>
        ({node, command: 'nv show vrf default router bgp neighbor ' + iface})));
    } else if (fault === 'missing-route'){
      const node = target.a.node;
      expect(probes).toMatchObject([
        {node, command: 'nv show interface lo ip address'},
        {node, command: 'nv show vrf default router bgp address-family ipv4-unicast route ' + checks.prefix},
      ]);
      expect(probes![1].label).toContain(checks.prefix);
    } else expect(probes).toBeUndefined();
    for (const field of [target.a.node, target.a.iface, 'session-state', target.b.node, checks.prefix]){
      expect(inspect).toContain(field);
    }
    const key = target.a.node + '/' + target.a.iface;
    if (first.has(key)) expect(inspect).toBe(first.get(key));
    first.set(key, inspect);
    expect(explain).toContain(fault === 'repair' ? (lang === 'zh' ? '没有配置 BGP 邻居' : 'no BGP neighbor')
      : fault === 'as-mismatch' ? 'Bad peer AS' : (lang === 'zh' ? 'tx-prefix 为 0' : 'tx-prefix at 0'));
    expect(inspect + explain).not.toMatch(/nv (set|unset|config)|fabric\.txt/);
  }
  expect(first.size).toBe(8);
});

it('offers both neighbor checks only for a live peer AS mismatch, even in a different starter fault', () => {
  const challenge = readStarterCase(lab, caseParam('02'))!;
  const {target} = challenge, {node, iface} = target.b;
  let sim = buildSim(lab, challenge);
  const probes = () => challengeHints(target, checkRepair(sim, solve(sim, START), target))?.probes;
  const routeChecks = probes();
  const expected = [target.a, target.b].map(({node, iface}) => ({node, command: 'nv show vrf default router bgp neighbor ' + iface}));
  const send = (cmd: string) => { sim = run(sim, solve(sim, START), node, cmd, 700).next!; };
  const setPeer = 'nv set vrf default router bgp neighbor ' + iface + ' remote-as ';
  send(setPeer + '65300');
  expect(probes()).toEqual(routeChecks);
  send('nv config apply');
  expect(probes()).toMatchObject(expected);
  send('nv set router bgp autonomous-system 65201');
  send('nv config apply');
  expect(probes()).toBeUndefined();
  send('nv set router bgp autonomous-system 65200');
  send('nv config apply');
  expect(probes()).toMatchObject(expected);
  send(setPeer + 'external');
  send('nv config apply');
  expect(probes()).toEqual(routeChecks);
});

it.each(['en', 'zh'])('offers the actual interface checks for a disconnected cable on every uplink in %s', lang => {
  setLang(lang);
  const links = lab.links.filter(l => l.kind === 'trunk');
  expect(links).toHaveLength(8);
  for (const target of links){
    const sim = buildSim(lab, {target, fault: 'missing-route'});
    const original = challengeHints(target, checkRepair(sim, solve(sim, START), target));
    const net = solve(sim, {links: {[lab.links.indexOf(target)]: {down: true, at: 700}}});
    const hints = challengeHints(target, checkRepair(sim, net, target))!;
    expect(hints.inspect).not.toContain('Interface down');
    expect(hints.explain).toMatch(/Interface down.*admin-status.*oper-status/);
    expect(hints.probes).toHaveLength(2);
    for (const [i, end] of [target.a, target.b].entries()){
      const {node, command, label} = hints.probes![i];
      expect(node).toBe(end.node);
      expect(label).toContain(end.node + ' ' + end.iface);
      expect(command).toBe('nv show interface ' + end.iface + ' link');
      const result = run(sim, net, node, command, 800);
      expect(result.next).toBeUndefined();
      expect(result.out.join(' ')).toMatch(/admin-status +up +oper-status +down/);
    }
    expect(challengeHints(target, checkRepair(sim, solve(sim, START), target))).toEqual(original);
  }
});

it.each(['en', 'zh'])('checks only the waiting session’s spine port and distinguishes missing and idle neighbors in %s', lang => {
  setLang(lang);
  for (const target of lab.links.filter(l => l.kind === 'trunk')){
    const {node, iface} = target.b;
    for (const missing of ['neighbor', 'local AS']){
      let sim = buildSim(lab, {target, fault: 'missing-route'});
      const send = (line: string) => { sim = run(sim, solve(sim, START), node, line, 700).next!; };
      const hints = () => challengeHints(target, checkRepair(sim, solve(sim, START), target))!;
      const original = hints();
      const peer = 'vrf default router bgp neighbor ' + iface;
      send('nv unset ' + (missing === 'neighbor' ? peer : 'router bgp autonomous-system'));
      expect(hints()).toEqual(original);
      send('nv config apply');
      const {inspect, explain, probes} = hints();
      expect(inspect).not.toContain('Waiting for peer');
      expect(explain).toMatch(/Waiting for peer.*session-state.*idle.*last-reset-reason/);
      expect(probes).toHaveLength(1);
      const [probe] = probes!;
      expect(probe.label).toContain(node + ' ' + iface);
      expect(probe.node).toBe(node);
      expect(probe.command).toBe('nv show ' + peer);
      const result = run(sim, solve(sim, START), probe.node, probe.command, 800);
      expect(result.next).toBeUndefined();
      if (missing === 'neighbor'){
        expect(result.note).toEqual({key: 'noNeighbor', arg: iface});
      } else {
        expect(result.out.join(' ')).toMatch(/session-state +idle .* last-reset-reason +No local AS/);
        expect(inspect).toContain('nv show router bgp');
        expect(explain).toContain('65200');
      }
      send('nv set ' + (missing === 'neighbor' ? peer + ' remote-as external' : 'router bgp autonomous-system 65200'));
      expect(hints().probes).toEqual(probes);
      send('nv config apply');
      expect(hints()).toEqual(original);
    }
  }
});

it('traces the planned leaf prefix through missing redistribution, missing address and recovery', () => {
  const challenge = readStarterCase(lab, caseParam('19'))!;
  const {target} = challenge, leaf = target.a.node;
  let sim = buildSim(lab, challenge);
  const hints = () => challengeHints(target, checkRepair(sim, solve(sim, START), target));
  const send = (line: string) => { sim = run(sim, solve(sim, START), leaf, line, 700).next!; };
  const inspect = ({node, command}: {node: string; command: string}) => {
    const result = run(sim, solve(sim, START), node, command, 800);
    expect(result.next).toBeUndefined();
    return result;
  };
  const [address, bgp] = hints()!.probes!;
  const prefix = '10.255.1.4/32';
  expect(inspect(address).out).toContain(prefix);
  expect(inspect(bgp).note).toEqual({key: 'noRoute', arg: prefix});
  send('nv set ' + REDISTRIBUTE);
  send('nv unset interface lo ip address');
  send('nv config apply');
  expect(hints()?.probes).toEqual([address, bgp]);
  expect(hints()?.explain).toContain('127.0.0.1/8');
  send('nv set interface lo ip address ' + prefix);
  expect(inspect(address).out).not.toContain(prefix);
  expect(inspect(bgp).note).toEqual({key: 'noRoute', arg: prefix});
  send('nv config apply');
  expect(hints()).toBeUndefined();
  expect(inspect(address).out).toContain(prefix);
  expect(inspect(bgp).out.join(' ')).toMatch(/1 +incomplete +on +32768 +0 .* \*v/);
});

it.each(['en', 'zh'])('checks the planned forward route and applied spine loopback on every uplink in %s', lang => {
  setLang(lang);
  for (const target of lab.links.filter(l => l.kind === 'trunk')){
    const leaf = target.a.node, spine = target.b.node;
    const prefix = lab.nodes.find(n => n.name === spine)!.loopback + '/32';
    for (const remove of [REDISTRIBUTE, 'interface lo ip address']){
      let sim = buildSim(lab, {target, fault: 'missing-route'});
      const send = (node: string, line: string) => { sim = run(sim, solve(sim, START), node, line, 700).next!; };
      const check = () => checkRepair(sim, solve(sim, START), target);
      const inspect = ({node, command}: {node: string; command: string}) => {
        const result = run(sim, solve(sim, START), node, command, 800);
        expect(result.next).toBeUndefined();
        return result;
      };
      send(spine, 'nv unset ' + remove);
      send(spine, 'nv config apply');
      expect(challengeHints(target, check())!.probes!.every(p => p.node === leaf)).toBe(true);
      send(leaf, 'nv set ' + REDISTRIBUTE);
      send(leaf, 'nv config apply');
      expect(check()).toMatchObject({session: {up: true}, returnRoute: true, replied: false, complete: false, spinePrefix: prefix});
      const {inspect: first, explain, probes} = challengeHints(target, check())!;
      expect(first).not.toContain(prefix);
      expect(explain).toContain(prefix);
      expect(probes).toMatchObject([
        {node: leaf, command: 'nv show vrf default router rib ipv4 route ' + prefix},
        {node: spine, command: 'nv show interface lo ip address'},
      ]);
      const [route, address] = probes!;
      send(spine, 'nv set ' + remove + (remove === REDISTRIBUTE ? '' : ' ' + prefix));
      expect(inspect(route).note).toEqual({key: 'noRoute', arg: prefix});
      expect(inspect(address).out.includes(prefix)).toBe(remove === REDISTRIBUTE);
      expect(challengeHints(target, check())?.probes).toEqual(probes);
      send(spine, 'nv config apply');
      expect(check().complete).toBe(true);
      expect(challengeHints(target, check())).toBeUndefined();
      expect(inspect(route).out.join(' ')).toContain(target.a.iface);
      expect(inspect(address).out).toContain(prefix);
    }
  }
});

it('follows applied changes and distinguishes a working ping from a correct local AS', () => {
  const challenge = readStarterCase(lab, caseParam('18'))!;
  const {target} = challenge;
  let sim = buildSim(lab, challenge);
  const hints = () => challengeHints(target, checkRepair(sim, solve(sim, START), target));
  const apply = (node: string, line: string) => {
    for (const cmd of [line, 'nv config apply']) sim = run(sim, solve(sim, START), node, cmd, 700).next!;
  };
  apply('spine01', 'nv set router bgp autonomous-system 65201');
  expect(hints()?.inspect).toContain('nv show router bgp');
  expect(hints()?.explain).toMatch(/65101.*65200/);
  apply('spine01', 'nv set router bgp autonomous-system 65200');
  expect(hints()?.explain).toContain('Bad peer AS');
  apply('spine01', 'nv unset vrf default router bgp neighbor ' + target.b.iface);
  expect(hints()?.explain).toContain('Waiting for peer');
  expect(hints()?.explain).toContain(target.b.iface);
  apply('spine01', 'nv set vrf default router bgp neighbor ' + target.b.iface + ' remote-as external');
  apply('leaf01', 'nv set vrf default router bgp neighbor swp3 remote-as external');
  expect(hints()).toBeUndefined();
  apply('spine01', 'nv unset ' + REDISTRIBUTE);
  expect(hints()?.explain).toContain('forward path');
  apply('leaf01', 'nv unset interface lo ip address');
  expect(hints()?.explain).toContain('counts all routes');
});

it('reviews only staged switches in topology order with the same lines as nv config diff', () => {
  let sim = buildSim(lab, 'repair');
  const send = (name: string, line: string) => {
    const r = run(sim, solve(sim, START), name, line, 700);
    sim = r.next ?? sim;
    return r.out;
  };
  expect(stagedChanges(sim)).toEqual([]);
  const neighbor = 'nv set vrf default router bgp neighbor swp3 remote-as external';
  send('leaf02', 'nv uns vrf def router bgp nei swp3');
  send('leaf01', neighbor);
  const before = JSON.stringify(sim);
  const changes = stagedChanges(sim);
  expect(JSON.stringify(sim)).toBe(before);
  expect(changes).toEqual([
    {name: 'leaf01', lines: ['+ ' + neighbor]},
    {name: 'leaf02', lines: ['- ' + neighbor]},
  ]);
  for (const {name, lines} of changes) expect(lines).toEqual(send(name, 'nv config diff'));
  send('leaf01', 'nv config apply');
  expect(stagedChanges(sim)).toEqual([changes[1]]);
  send('leaf02', neighbor);
  expect(stagedChanges(sim)).toEqual([]);
});

it('uses the last applied settings as the baseline even when they differ from the plan', () => {
  let sim = buildSim(lab);
  const asn = 'nv set router bgp autonomous-system ';
  const send = (line: string) => { sim = run(sim, solve(sim, START), 'spine01', line, 700).next!; };
  send(asn + '65310');
  send('nv config apply');
  send(asn + '65311');
  send(asn + '65312');
  expect(stagedChanges(sim)).toEqual([{name: 'spine01', lines: ['- ' + asn + '65310', '+ ' + asn + '65312']}]);
  send(asn + '65310');
  expect(stagedChanges(sim)).toEqual([]);
});
