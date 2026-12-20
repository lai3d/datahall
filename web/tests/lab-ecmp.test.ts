import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {REDISTRIBUTE, starterLabUrl, starterMode} from '../src/lab-config.ts';
import {checkEcmp, ecmpBaseline} from '../src/lab-ecmp.ts';
import {starterLab} from '../src/lab-export.ts';
import {buildSim, run, solve, START, type SimState} from '../src/lab-sim.ts';

const lab = starterLab(CAT, CABLES)!;
function exercise(){
  let sim = buildSim(lab, 'ecmp');
  const send = (node: string, command: string) => {
    sim = run(sim, solve(sim, START), node, command, 700).next!;
  };
  return {
    send,
    check: (state: SimState = START) => checkEcmp(sim, solve(sim, state), state),
    apply: (node: string) => send(node, 'nv config apply'),
  };
}

it('shares only the ECMP starter and language and keeps the original AS plan', () => {
  for (const lang of ['en', 'zh'] as const){
    expect(starterLabUrl('https://user:secret@example.test/editor/?campaign=private#layout=private', lang, 'ecmp'))
      .toBe(`https://example.test/editor/?lang=${lang}&lab=ecmp`);
  }
  expect(starterMode('ecmp')).toBe('ecmp');
  expect(starterMode('ecmp-result')).toBe('ready');
  const {reading, changes, network, complete} = exercise().check();
  expect(reading).toEqual({learned: 2, peers: ['spine01'], replied: true});
  expect(ecmpBaseline(lab)).toEqual(reading);
  expect(network.blockers.map(i => i.kind)).toEqual(['ecmp']);
  expect(complete).toBe(false);
  expect(changes).toEqual([{node: 'spine02', value: 65210, planned: 65200, matches: false}]);
  expect(lab.commands.spine02).toContain('nv set router bgp autonomous-system 65200');
  expect(buildSim(lab).devices.spine02.asn).toBe(65200);
});

it('grades the applied repair and revokes it if a path or the ping reply is lost', () => {
  const {check, send, apply} = exercise();
  send('spine02', 'nv set router bgp autonomous-system 65200');
  expect(check().complete).toBe(false);
  apply('spine02');
  expect(check()).toMatchObject({complete: true, changes: [], reading: {
    learned: 2, peers: ['spine01', 'spine02'], replied: true,
  }});
  expect(ecmpBaseline(lab).peers).toEqual(['spine01']);
  const link = lab.links.findIndex(l => l.a.node === 'leaf02' && l.b.node === 'spine01');
  expect(check({links: {[link]: {down: true, at: 800}}})).toMatchObject({
    complete: false, reading: {peers: ['spine02'], replied: true},
  });
  send('leaf01', 'nv unset ' + REDISTRIBUTE);
  expect(check().complete).toBe(true);
  apply('leaf01');
  expect(check()).toMatchObject({complete: false, reading: {peers: ['spine01', 'spine02'], replied: false}});
});

it('rejects matching but incorrect spine AS numbers and off-plan leaf AS numbers', () => {
  const {check, send, apply} = exercise();
  const setAs = (node: string, asn: number) => {
    send(node, 'nv set router bgp autonomous-system ' + asn);
    apply(node);
  };
  setAs('spine01', 65210);
  expect(check().network.both).toBe(true);
  expect(check().changes.map(c => c.node)).toEqual(['spine01', 'spine02']);
  expect(check().complete).toBe(false);
  setAs('spine01', 65200);
  setAs('spine02', 65200);
  for (const node of ['leaf01', 'leaf02']){
    setAs(node, 65150);
    expect(check().network.both).toBe(true);
    expect(check().complete).toBe(false);
    setAs(node, check().changes[0].planned);
    expect(check().complete).toBe(true);
  }
});
