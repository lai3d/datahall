import {afterEach, expect, it} from 'vitest';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import {firstDebrief} from '../src/lab-first-review.ts';
import {uplinkDebrief} from '../src/lab-uplink-review.ts';
import {CAT, CABLES} from '../src/catalog.ts';
import {starterLab} from '../src/lab-export.ts';
import {REDISTRIBUTE} from '../src/lab-config.ts';
import {FIRST_PING, FIRST_TRACE, firstNetwork, NEIGHBORS, observeFirstStep, observeFirstWalk,
  syncFirstStep, syncFirstWalk, type FirstStep, type FirstWalk} from '../src/lab-first-checks.ts';
import {nextUplink, pathCounts, quizResult, startUplinkQuiz, syncUplinks, type UplinkDrill} from '../src/lab-uplinks.ts';
import {buildSim, run, solve, START, type SimState} from '../src/lab-sim.ts';

afterEach(() => setLang(DEFAULT_LANG));

const lab = starterLab(CAT, CABLES)!;
const sim = buildSim(lab);
const cut = (...peers: string[]): SimState => ({links: Object.fromEntries(peers.map(peer =>
  [lab.links.findIndex(l => l.a.node === 'leaf01' && l.b.node === peer), {down: true, at: 650}]))});
const single = cut('spine01');
const read = (state = START) => firstNetwork(sim, solve(sim, state), state)!;
const check = (step: FirstStep, command: string, state = START, node = 'leaf01') => {
  const result = run(sim, solve(sim, state), node, command, 700);
  return observeFirstStep(step, read(state), node, result.observation);
};

it('requires two pairs of observations and a restored path before completion', () => {
  expect(read()).toMatchObject({primaryPort: 'swp3', backupPort: 'swp4', both: true, single: false});
  expect(check('neighbors', NEIGHBORS)).toBe('ping');
  expect(check('ping', FIRST_PING)).toBe('cut');
  expect(syncFirstStep('cut', read())).toBe('cut');
  expect(read(single)).toMatchObject({both: false, single: true, cut: true});
  expect(syncFirstStep('cut', read(single))).toBe('compare');
  expect(check('compare', 'sudo nv show vrf default router bgp neighbor', single)).toBe('repeat');
  expect(check('repeat', 'ping -c 3 10.255.1.2', single)).toBe('restore');
  expect(syncFirstStep('restore', read(single))).toBe('restore');
  expect(syncFirstStep('restore', read())).toBe('done');
  expect(syncFirstStep('done', read(single))).toBe('neighbors');
});

it('ignores commands on other devices, incomplete checks and pings to a different destination', () => {
  expect(check('neighbors', NEIGHBORS, START, 'spine01')).toBe('neighbors');
  for (const line of [FIRST_PING, NEIGHBORS + ' swp3', 'nv show vrf default router bgp', 'hostname']){
    expect(check('neighbors', line)).toBe('neighbors');
  }
  for (const line of ['ping spine01', 'ping nowhere', 'traceroute leaf02', NEIGHBORS]){
    expect(check('ping', line)).toBe('ping');
  }
  expect(check('ping', FIRST_PING, START, 'leaf03')).toBe('ping');
  expect(check('compare', FIRST_PING, single)).toBe('compare');
  expect(check('repeat', FIRST_PING, cut('spine01', 'spine02'))).toBe('repeat');
});

it('rejects the wrong cable, early cuts and a second lost path even if the first ping worked', () => {
  const wrong = read(cut('spine02')), isolated = read(cut('spine01', 'spine02'));
  expect(wrong).toMatchObject({both: false, single: false, cut: false});
  expect(isolated).toMatchObject({both: false, single: false, cut: true});
  expect(syncFirstStep('cut', wrong)).toBe('neighbors');
  expect(syncFirstStep('ping', read(single))).toBe('neighbors');
  expect(syncFirstStep('repeat', read())).toBe('cut');
  expect(syncFirstStep('restore', isolated)).toBe('neighbors');
  expect(check('neighbors', NEIGHBORS, single)).toBe('neighbors');
});

it('distinguishes cuts, disabled interfaces and missing BGP neighbors without diagnosing unrelated cables', () => {
  const primary = lab.links[read().link], backup = lab.links[read().backup];
  expect(read().blockers).toEqual([]);
  expect(read(cut('spine01', 'spine02')).blockers).toEqual([
    {kind: 'cable', link: primary}, {kind: 'cable', link: backup},
  ]);
  const unrelated = lab.links.findIndex(l => l.a.node === 'leaf03' && l.kind === 'trunk');
  expect(read({links: {[unrelated]: {down: true, at: 600}}}).blockers).toEqual([]);

  const edit = (node: string, command: string) => {
    const staged = run(sim, solve(sim, START), node, command, 700).next!;
    expect(firstNetwork(staged, solve(staged, START), START)!.blockers).toEqual([]);
    return run(staged, solve(staged, START), node, 'nv config apply', 701).next!;
  };
  const disabled = edit('spine02', 'nv unset interface swp1');
  expect(firstNetwork(disabled, solve(disabled, single), single)!.blockers).toEqual([
    {kind: 'cable', link: primary}, {kind: 'disabled', end: backup.b},
  ]);
  const missing = edit('leaf01', 'nv unset vrf default router bgp neighbor swp3');
  expect(firstNetwork(missing, solve(missing, START), START)!.blockers).toEqual([{kind: 'bgp', link: primary}]);
});

it('locates a fault beyond the first hop and identifies the missing path even with working ping', () => {
  const reversed = buildSim({...lab, links: [...lab.links].reverse()});
  const index = reversed.lab.links.findIndex(l => l.a.node === 'leaf02' && l.b.node === 'spine02');
  const state = {links: {[index]: {down: true, at: 650}}};
  const n = firstNetwork(reversed, solve(reversed, state), state)!;
  expect(n).toMatchObject({primaryUp: true, backupUp: true, replied: true, both: false});
  expect(n.blockers).toEqual([
    {kind: 'cable', link: reversed.lab.links[index]}, {kind: 'route', missing: ['spine02']},
  ]);
});

it.each([
  ['leaf02', '10.255.1.2/32'],
  ['leaf01', '10.255.1.1/32'],
])('checks the applied loopback before redistribution on %s', (node, prefix) => {
  let current = sim;
  const send = (command: string) => {
    current = run(current, solve(current, START), node, command, 700).next!;
  };
  const issues = (state = START) => firstNetwork(current, solve(current, state), state)!.blockers;
  const origin = {kind: 'origin', node, prefix};
  const address = 'interface lo ip address ' + prefix;
  send('nv unset ' + address);
  send('nv unset ' + REDISTRIBUTE);
  expect(issues()).toEqual([]);
  send('nv config apply');
  expect(issues().at(-1)).toEqual({...origin, status: 'address'});
  expect(issues(single).some(issue => issue.kind === 'origin')).toBe(false);

  send('nv set ' + address);
  expect(issues().at(-1)).toEqual({...origin, status: 'address'});
  send('nv config apply');
  expect(issues()).toEqual([
    node === 'leaf02' ? {kind: 'route', missing: ['spine01', 'spine02']} : {kind: 'return', source: '10.255.1.1'},
    {...origin, status: 'redistribution'},
  ]);
  send('nv set ' + REDISTRIBUTE);
  expect(issues().at(-1)).toEqual({...origin, status: 'redistribution'});
  send('nv config apply');
  expect(issues()).toEqual([]);
});

it('recognizes a locally originated prefix even when the receiving leaf rejects its own AS in the path', () => {
  const staged = run(sim, solve(sim, START), 'leaf02', 'nv set router bgp autonomous-system ' + sim.devices.leaf01.asn, 700).next!;
  const broken = run(staged, solve(staged, START), 'leaf02', 'nv config apply', 701).next!;
  const net = solve(broken, START);
  expect(net.sessions.leaf01.every(s => s.up)).toBe(true);
  expect(net.sessions.leaf02.every(s => s.up)).toBe(true);
  expect(firstNetwork(broken, net, START)!.blockers).toEqual([
    {kind: 'route', missing: ['spine01', 'spine02']},
    {kind: 'origin', node: 'leaf02', prefix: '10.255.1.2/32', status: 'local', trace: {
      receiver: 'leaf01', receiverAs: 65101,
      leaves: [
        {node: 'leaf02', value: 65101, planned: 65102, matches: false},
        {node: 'leaf01', value: 65101, planned: 65101, matches: true},
      ],
      spines: [
        {node: 'spine01', path: [65200, 65101], loop: true},
        {node: 'spine02', path: [65200, 65101], loop: true},
      ],
    }},
  ]);
});

it('builds each candidate from the applied spine AS and selected route, then clears the diagnosis on repair', () => {
  let current = sim;
  const send = (node: string, command: string) => {
    current = run(current, solve(current, START), node, command, 700).next!;
  };
  const issues = (state = START) => firstNetwork(current, solve(current, state), state)!.blockers;
  send('leaf01', 'nv set router bgp autonomous-system 65102');
  send('leaf01', 'nv config apply');
  send('spine02', 'nv set router bgp autonomous-system 65210');
  expect(issues().at(-1)).toMatchObject({trace: {spines: [{path: [65200, 65102]}, {path: [65200, 65102]}]}});
  send('spine02', 'nv config apply');
  const issue = issues().at(-1);
  expect(issue).toMatchObject({trace: {
    receiver: 'leaf01', receiverAs: 65102,
    leaves: [{node: 'leaf02', matches: true}, {node: 'leaf01', value: 65102, planned: 65101, matches: false}],
    spines: [
      {node: 'spine01', path: [65200, 65102], loop: true},
      {node: 'spine02', path: [65210, 65102], loop: true},
    ],
  }});
  expect(issues(single).some(i => i.kind === 'origin')).toBe(false);
  send('leaf01', 'nv set router bgp autonomous-system 65101');
  expect(issues().at(-1)).toEqual(issue);
  send('leaf01', 'nv config apply');
  // The receiver now learns both routes, but only the best one reaches the RIB.
  expect(issues()).toEqual([{kind: 'ecmp', prefix: '10.255.1.2/32', paths: {
    best: {node: 'spine01', iface: 'swp3', asPath: [65200, 65102], routerId: '10.255.2.1'},
    other: {node: 'spine02', iface: 'swp4', asPath: [65210, 65102], routerId: '10.255.2.2', plannedAs: 65200},
  }}]);
  send('spine02', 'nv set router bgp autonomous-system 65200');
  send('spine02', 'nv config apply');
  expect(issues()).toEqual([]);
});

it('follows the installed path when router IDs change and keeps single-path faults separate', () => {
  let current = sim;
  const send = (node: string, command: string) => {
    current = run(current, solve(current, START), node, command, 700).next!;
  };
  const network = (state = START) => firstNetwork(current, solve(current, state), state)!;
  send('spine01', 'nv set router bgp autonomous-system 65210');
  expect(network().blockers).toEqual([]);
  send('spine01', 'nv config apply');
  expect(network()).toMatchObject({both: false, replied: true, peers: ['spine01'], blockers: [
    {kind: 'ecmp', paths: {best: {node: 'spine01', plannedAs: 65200}, other: {node: 'spine02'}}},
  ]});
  expect(network(single).blockers.map(i => i.kind)).toEqual(['cable']);
  send('spine02', 'nv unset router bgp router-id');
  send('spine02', 'nv config apply');
  expect(network()).toMatchObject({peers: ['spine02'], blockers: [{kind: 'ecmp', paths: {
    best: {node: 'spine02', iface: 'swp4', routerId: '0.0.0.0', asPath: [65200, 65102]},
    other: {node: 'spine01', iface: 'swp3', routerId: '10.255.2.1', asPath: [65210, 65102]},
  }}]});
  send('spine01', 'nv unset router bgp router-id');
  send('spine01', 'nv config apply');
  expect(network()).toMatchObject({peers: ['spine01'], blockers: [{kind: 'ecmp', paths: {
    best: {node: 'spine01', routerId: '0.0.0.0'}, other: {node: 'spine02', routerId: '0.0.0.0'},
  }}]});
  send('spine01', 'nv set router bgp autonomous-system 65200');
  expect(network().blockers[0].kind).toBe('ecmp');
  send('spine01', 'nv config apply');
  expect(network()).toMatchObject({both: true, peers: ['spine01', 'spine02'], blockers: []});
});

it('uses applied forwarding and the return path, even with both BGP sessions established', () => {
  const staged = run(sim, solve(sim, START), 'leaf01', 'nv unset ' + REDISTRIBUTE, 700).next!;
  expect(firstNetwork(staged, solve(staged, START), START)?.both).toBe(true);
  const broken = run(staged, solve(staged, START), 'leaf01', 'nv config apply', 701).next!;
  const net = solve(broken, START);
  expect(net.sessions.leaf01.filter(s => s.up)).toHaveLength(2);
  expect(net.rib.leaf01.find(r => r.prefix === '10.255.1.2/32')?.hops).toHaveLength(2);
  expect(run(broken, net, 'leaf01', FIRST_PING, 702).observation).toBeUndefined();
  expect(firstNetwork(broken, net, START)?.both).toBe(false);
  expect(firstNetwork(broken, net, START)?.blockers).toEqual([
    {kind: 'return', source: '10.255.1.1'},
    {kind: 'origin', node: 'leaf01', prefix: '10.255.1.1/32', status: 'redistribution'},
  ]);
  expect(firstNetwork(broken, solve(broken, single), single)?.single).toBe(false);
});

it('targets the same starter cable when the lab links are reordered', () => {
  const reordered = buildSim({...lab, links: [...lab.links].reverse()});
  const network = firstNetwork(reordered, solve(reordered, START), START)!;
  expect(reordered.lab.links[network.link]).toEqual(lab.links[read().link]);
  expect(network.both).toBe(true);
});

const inspect = (walk: FirstWalk, state: SimState, command = FIRST_TRACE, node = 'leaf01') => {
  const result = run(sim, solve(sim, state), node, command, 700);
  return observeFirstWalk(walk, read(state), node, result.observation);
};

it('retains actual traceroute hops and the installed alternatives at each probe through recovery', () => {
  const before = inspect({step: 'cut'}, START, 'traceroute 10.255.1.2');
  expect(before).toEqual({step: 'cut', before: {
    hops: [{node: 'spine01', ip: '10.255.2.1'}, {node: 'leaf02', ip: '10.255.1.2'}],
    peers: ['spine01', 'spine02'],
  }});
  const after = inspect(syncFirstWalk(before, read(single)), single);
  expect(after).toEqual({...before, step: 'compare', after: {
    hops: [{node: 'spine02', ip: '10.255.2.2'}, {node: 'leaf02', ip: '10.255.1.2'}],
    peers: ['spine02'],
  }});
  const repeat = inspect(after, single, NEIGHBORS);
  const restore = inspect(repeat, single, FIRST_PING);
  const done = syncFirstWalk(restore, read());
  expect(done).toEqual({...after, step: 'done', afterChecks: {primaryUp: false, backupUp: true, replied: true}});
  expect(inspect(done, START)).toBe(done);
  expect(syncFirstWalk(repeat, read())).toEqual(before);
  expect(syncFirstWalk(restore, read(cut('spine01', 'spine02')))).toEqual({step: 'neighbors'});
});

it('records only successful leaf01 to leaf02 probes in the active phase and never fills in a skipped trace', () => {
  const walk: FirstWalk = {step: 'ping'};
  expect(inspect(walk, START, FIRST_TRACE, 'spine01')).toBe(walk);
  expect(inspect(walk, START, 'traceroute spine02')).toBe(walk);
  expect(inspect(walk, START, 'traceroute -i swp1 leaf02')).toBe(walk);
  expect(inspect(walk, cut('spine02'))).toBe(walk);
  expect(inspect({step: 'neighbors'}, single)).toEqual({step: 'neighbors'});
  const cutStep = inspect(walk, START, FIRST_PING);
  expect(cutStep).toEqual({step: 'cut', beforeChecks: {primaryUp: true, backupUp: true, replied: true}});
  const onlyAfter = inspect(syncFirstWalk(cutStep, read(single)), single);
  expect(onlyAfter.before).toBeUndefined();
  expect(onlyAfter.after?.peers).toEqual(['spine02']);
  const early = inspect({step: 'neighbors'}, START);
  expect(early.before).toBeDefined();
  expect(syncFirstWalk(early, read(single))).toEqual({step: 'neighbors'});
});

function firstRound(before: boolean, after: boolean){
  let walk = inspect({step: 'neighbors'}, START, NEIGHBORS);
  if (before) walk = inspect(walk, START);
  walk = inspect(walk, START, FIRST_PING);
  walk = syncFirstWalk(walk, read(single));
  walk = inspect(walk, single, NEIGHBORS);
  walk = inspect(walk, single, FIRST_PING);
  if (after) walk = inspect(walk, single, 'traceroute 10.255.1.2');
  return walk;
}

it.each(['en', 'zh'])('copies only observed paths and verified first checks in %s', lang => {
  setLang(lang);
  const zh = lang === 'zh';
  const href = 'https://user:secret@example.test/editor/?campaign=private&lab=dual-uplink#layout=private';
  const passed = zh ? '通' : 'passed';
  const both = 'BGP swp3 established | BGP swp4 established | ping · ' + passed;
  const one = 'BGP swp3 idle | BGP swp4 established | ping · ' + passed;
  const skipped = zh ? 'traceroute · 已跳过' : 'traceroute · Skipped';
  const peers = zh ? '路由表中的下一跳' : 'Routing table next hops';
  for (const before of [true, false]) for (const after of [true, false]){
    const restore = firstRound(before, after);
    expect(firstDebrief(restore, read(single))).toBeUndefined();
    const done = syncFirstWalk(restore, read());
    const text = firstDebrief(done, read())!(href);
    const [title, initial, cut, recovery, link] = text.split('\n\n');
    expect(title).toContain(zh ? '首次网络检查' : 'First network checks');
    expect(title).toContain('leaf01 → leaf02 · 10.255.1.2/32');
    expect(initial.split('\n')).toEqual([zh ? '断链前' : 'Before the cut', both, ...(before
      ? ['traceroute · leaf01 → spine01 (10.255.2.1) → leaf02 (10.255.1.2)', peers + ' · spine01, spine02'] : [skipped])]);
    expect(cut.split('\n')).toEqual([zh ? '断链后' : 'After the cut', one, ...(after
      ? ['traceroute · leaf01 → spine02 (10.255.2.2) → leaf02 (10.255.1.2)', peers + ' · spine02'] : [skipped])]);
    expect(recovery).toContain(zh ? '自动检查' : 'automatic check');
    expect(recovery).toContain(both);
    expect(recovery).not.toContain('traceroute');
    expect(link.split('\n').at(-1)).toBe(`https://example.test/editor/?lang=${lang}&lab=first-checks`);
    expect(text).not.toMatch(/private|secret|campaign|layout|dual-uplink|nv show/);
    expect(firstDebrief(done, read(single))).toBeUndefined();
    expect(syncFirstWalk(done, read(single))).toEqual({step: 'neighbors'});
  }
});

it('requires complete evidence and discards traces from an interrupted cut', () => {
  expect(firstDebrief({step: 'done'}, read())).toBeUndefined();
  const before = inspect(inspect({step: 'neighbors'}, START, NEIGHBORS), START, FIRST_PING);
  const early = inspect(syncFirstWalk(before, read(single)), single);
  expect(early.after).toBeDefined();
  const reset = syncFirstWalk(early, read());
  expect(reset).toEqual(before);
  const retry = inspect(syncFirstWalk(reset, read(single)), single, NEIGHBORS);
  const done = syncFirstWalk(inspect(retry, single, FIRST_PING), read());
  const text = firstDebrief(done, read())!('https://example.test/');
  expect(text.match(/traceroute · Skipped/g)).toHaveLength(2);
  expect(text).not.toContain('10.255.2.2');
});

const isolated = cut('spine01', 'spine02');
const begin = () => syncUplinks({rows: []}, read());

it('cycles through 2 → 1 → 0 → 1 → 2 next hops using only the requested leaf01 cables', () => {
  let drill: UplinkDrill = begin();
  let state = START;
  for (const [peer, reconnect] of [['spine01', false], ['spine02', false], ['spine01', true], ['spine02', true]] as const){
    const action = nextUplink(drill, read(state))!;
    expect(action).toMatchObject({spine: peer, reconnect});
    expect(lab.links[action.link]).toMatchObject({a: {node: 'leaf01', iface: action.port}, b: {node: peer}});
    state = {links: {...state.links, [action.link]: {down: !reconnect, at: 700}}};
    drill = syncUplinks(drill, read(state));
    expect(syncUplinks(drill, read(state))).toBe(drill);
  }
  expect(nextUplink(drill, read(state))).toBeUndefined();
  expect(drill.rows.map(r => [r.primaryUp, r.backupUp, r.peers, r.replied])).toEqual([
    [true, true, ['spine01', 'spine02'], true],
    [false, true, ['spine02'], true],
    [false, false, [], false],
    [true, false, ['spine01'], true],
    [true, true, ['spine01', 'spine02'], true],
  ]);
  expect(syncUplinks(drill, read(single)).rows).toHaveLength(2);
});

it('follows manual cuts in either order and requires both recovery stages', () => {
  const other = read(cut('spine02'));
  const one = syncUplinks(begin(), other);
  expect(nextUplink(one, other)).toMatchObject({spine: 'spine01', reconnect: false});
  expect(syncUplinks(one, read())).toEqual(begin());
  const down = syncUplinks(one, read(isolated));
  expect(syncUplinks(down, read())).toEqual(begin());
  const restored = syncUplinks(down, read(single));
  expect(restored.rows[3].peers).toEqual(['spine02']);
  expect(nextUplink(restored, read(single))).toMatchObject({spine: 'spine01', reconnect: true});
  expect(syncUplinks(restored, read(isolated))).toEqual(down);
  expect(syncUplinks(restored, read()).rows).toHaveLength(5);
});

it('blocks partial starts, absent neighbors, unrelated path failures and failed returns', () => {
  const blocked = syncUplinks({rows: []}, read(single));
  expect(blocked.rows).toHaveLength(0);
  expect(nextUplink(blocked, read(single))).toMatchObject({spine: 'spine01', reconnect: true});
  expect(syncUplinks(blocked, read())).toEqual(begin());
  expect(syncUplinks(begin(), read(isolated))).toEqual(blocked);
  const leaf02 = lab.links.findIndex(l => l.a.node === 'leaf02' && l.b.node === 'spine02');
  const unrelated = read({links: {[leaf02]: {down: true, at: 600}}});
  expect(unrelated.peers).toEqual(['spine01']);
  expect(syncUplinks(begin(), unrelated)).toEqual(blocked);
  expect(nextUplink(blocked, unrelated)).toBeUndefined();
  const one = syncUplinks(begin(), read(single));
  expect(syncUplinks(one, {...read(isolated), backupUp: undefined})).toEqual(blocked);
  expect(syncUplinks(one, {...read(isolated), unreachable: false})).toEqual(blocked);
  const staged = run(sim, solve(sim, START), 'leaf01', 'nv unset ' + REDISTRIBUTE, 700).next!;
  const broken = run(staged, solve(staged, START), 'leaf01', 'nv config apply', 701).next!;
  const noReturn = firstNetwork(broken, solve(broken, START), START)!;
  expect(noReturn).toMatchObject({primaryUp: true, backupUp: true, replied: false});
  expect(syncUplinks(one, noReturn)).toEqual(blocked);
});

const completed = () => [single, isolated, cut('spine02'), START].reduce(
  (drill, state) => syncUplinks(drill, read(state)), begin());

it('draws separate quiz evidence for both links, either single link and neither link', () => {
  const done = completed();
  for (const [draw, side, state] of [[0, 0, START], [0.5, 0, single], [0.5, 0.9, cut('spine02')], [0.99, 0, isolated]] as const){
    const values = [draw, side];
    const question = startUplinkQuiz(done, lab, read(), () => values.shift()!);
    const quiz = question.quiz!, {primaryUp, backupUp, peers, replied} = read(state);
    expect(quiz.example).toEqual({primaryUp, backupUp, peers, replied});
    expect(question.rows).toBe(done.rows);
    expect(done.quiz).toBeUndefined();
    expect(quizResult(quiz)).toBeUndefined();
    for (const choice of pathCounts){
      expect(quizResult({...quiz, choice})).toBeUndefined();
      expect(quizResult({...quiz, choice, submitted: true})).toEqual({paths: peers.length, correct: choice === peers.length});
    }
  }
});

it('keeps a quiz stable until submission, changes the next case and clears it when the drill restarts', () => {
  const initial = begin();
  expect(startUplinkQuiz(initial, lab, read())).toBe(initial);
  const question = startUplinkQuiz(completed(), lab, read(), () => 0.99);
  expect(startUplinkQuiz(question, lab, read())).toBe(question);
  expect(syncUplinks(question, read())).toBe(question);
  const answered = {...question, quiz: {...question.quiz!, choice: 0 as const, submitted: true}};
  const hidden = {...answered, quiz: {...answered.quiz, open: false}};
  expect(startUplinkQuiz(hidden, lab, read())).toEqual(answered);
  const next = startUplinkQuiz(answered, lab, read(), () => 0.99);
  expect(next.quiz?.example.peers).toHaveLength(1);
  expect(next.quiz?.choice).toBeUndefined();
  expect(next.quiz?.submitted).toBe(false);
  expect(syncUplinks(next, read(single)).quiz).toBeUndefined();
});

it.each(['en', 'zh'])('copies all five readings in the actual cable order without the quiz or private URL in %s', lang => {
  setLang(lang);
  const zh = lang === 'zh';
  const href = 'https://user:secret@example.test/editor/?lang=en&campaign=private&lab=mixed#layout=private';
  const done = [cut('spine02'), isolated, single, START].reduce(
    (drill, state) => syncUplinks(drill, read(state)), begin());
  const copy = uplinkDebrief(done, read())!(href);
  const [title, table, explanation, footer] = copy.split('\n\n');
  expect(title).toContain(zh ? '双上联中断练习' : 'Dual uplink outage drill');
  expect(title).toContain('leaf01 → leaf02 · 10.255.1.2/32');
  const ok = zh ? '通' : 'passed';
  expect(table.split('\n')).toEqual([
    [zh ? '阶段' : 'Stage', 'BGP swp3', 'BGP swp4', zh ? '下一跳' : 'Next hops', 'ping'],
    [zh ? '初始' : 'Start', 'established', 'established', 'spine01, spine02', ok],
    [zh ? '断开一条' : 'One down', 'established', 'idle', 'spine01', ok],
    [zh ? '全部断开' : 'Both down', 'idle', 'idle', zh ? '无路由' : 'No route', zh ? '不通' : 'failed'],
    [zh ? '恢复一条' : 'One back', 'idle', 'established', 'spine02', ok],
    [zh ? '全部恢复' : 'Both back', 'established', 'established', 'spine01, spine02', ok],
  ].map(fields => fields.join(' | ')));
  expect(explanation).toContain(zh ? '恢复第一条上联时就能 ping 通' : 'first uplink restored connectivity');
  expect(explanation).toContain(zh ? '重新具备冗余' : 'second restored redundancy');
  expect(footer.split('\n').at(-1)).toBe(`https://example.test/editor/?lang=${lang}&lab=dual-uplink`);
  expect(copy).not.toMatch(/private|secret|campaign|layout|mixed|user/);
  const question = startUplinkQuiz(done, lab, read(), () => 0.5);
  const answered = {...question, quiz: {...question.quiz!, choice: 0 as const, submitted: true}};
  expect(uplinkDebrief(answered, read())!(href)).toBe(copy);
});

it('withholds the summary until separate recovery steps and removes it on another cut', () => {
  let drill = begin();
  for (const state of [single, isolated, cut('spine02'), START]){
    expect(uplinkDebrief(drill, read())).toBeUndefined();
    drill = syncUplinks(drill, read(state));
  }
  expect(uplinkDebrief(drill, read())).toBeDefined();
  expect(uplinkDebrief(drill, read(single))).toBeUndefined();
  const interrupted = syncUplinks(drill, read(single));
  expect(uplinkDebrief(syncUplinks(interrupted, read()), read())).toBeUndefined();
});
