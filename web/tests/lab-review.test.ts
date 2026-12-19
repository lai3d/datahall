import {afterEach, expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import {caseParam, readStarterCase, REDISTRIBUTE} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {challengeReview} from '../src/lab-review.ts';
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
