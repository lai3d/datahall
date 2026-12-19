import {afterEach, expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import {caseParam, readStarterCase, REDISTRIBUTE} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {challengeHints, challengeReview} from '../src/lab-review.ts';
import {buildSim, checkRepair, run, solve, START} from '../src/lab-sim.ts';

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
    expect(challengeReview(challenge, check(), id)).toBeUndefined();
    send(fault === 'missing-route' ? 'nv set ' + REDISTRIBUTE : `nv set vrf default router bgp neighbor ${iface} remote-as external`);
    expect(challengeReview(challenge, check(), id)).toBeUndefined();
    send('nv config apply');
    const checks = check();
    expect(challengeHints(target, checks)).toBeUndefined();
    const review = challengeReview(challenge, checks, id)!;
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

it.each(['en', 'zh'])('starts with the same inspection for each uplink and explains the actual evidence in %s', lang => {
  setLang(lang);
  const first = new Map<string, string>();
  for (let n = 1; n <= 24; n++){
    const challenge = readStarterCase(lab, caseParam(String(n).padStart(2, '0')))!;
    const {target, fault} = challenge;
    const sim = buildSim(lab, challenge);
    const checks = checkRepair(sim, solve(sim, START), target);
    const {inspect, explain} = challengeHints(target, checks)!;
    for (const field of [target.a.node, target.a.iface, 'session-state', target.b.node, checks.prefix]){
      expect(inspect).toContain(field);
    }
    const key = target.a.node + '/' + target.a.iface;
    if (first.has(key)) expect(inspect).toBe(first.get(key));
    first.set(key, inspect);
    expect(explain).toContain(fault === 'repair' ? (lang === 'zh' ? '没有配置 BGP 邻居' : 'no BGP neighbor')
      : fault === 'as-mismatch' ? 'Bad peer AS' : (lang === 'zh' ? 'sent-prefixes 为 0' : 'sent-prefixes at 0'));
    expect(inspect + explain).not.toMatch(/nv (set|unset|config)|fabric\.txt/);
  }
  expect(first.size).toBe(8);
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
