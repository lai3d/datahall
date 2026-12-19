import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {REDISTRIBUTE, repairLink, starterCaseId, starterMode} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {mixedProgress, recordPrediction, startMixed} from '../src/lab-mixed.ts';
import {buildSim, checkRepair, run, solve, START} from '../src/lab-sim.ts';

const lab = starterLab(CAT, CABLES)!;
const target = repairLink(lab)!;

it('offers every permutation once across the 4 × 3 × 2 shuffle choices', () => {
  expect(starterMode('mixed')).toBe('mixed');
  const permutations = new Set<string>();
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 2; k++){
    const draws = [i / 4, j / 3, k / 2];
    const {rounds, index} = startMixed(target, () => draws.shift()!);
    expect(index).toBe(0);
    const faults = rounds.map(r => r.fault);
    permutations.add(faults.join(','));
    expect(faults.sort()).toEqual(['forward-route', 'missing-local-as', 'missing-peer', 'missing-route']);
    for (const round of rounds){
      expect(round.target).toBe(target);
      expect(starterCaseId(round)).toBeUndefined();
      expect(round.prediction).toBeUndefined();
    }
  }
  expect(permutations.size).toBe(24);
});

it('counts only verified repairs and scores first diagnoses independently of retries', () => {
  let session = startMixed(target, () => 0.99);
  for (const [index, round] of session.rounds.entries()){
    session = {...session, index};
    const guess = index === 0 ? 'missing-route' : index === 1 ? null : round.fault;
    let sim = buildSim(lab, round);
    const progress = () => mixedProgress(session, checkRepair(sim, solve(sim, START), target));
    const node = round.fault === 'missing-route' ? target.a.node : target.b.node;
    const send = (line: string) => { sim = run(sim, solve(sim, START), node, line, 700).next!; };
    expect(progress()).toEqual({repaired: index, total: 4, canAdvance: false});
    if (guess) session = recordPrediction(session, guess);
    send(round.fault === 'missing-local-as' ? 'nv set router bgp autonomous-system 65200' :
      round.fault === 'missing-peer' ? `nv set vrf default router bgp neighbor ${target.b.iface} remote-as external` :
        'nv set ' + REDISTRIBUTE);
    expect(progress().canAdvance).toBe(false);
    send('nv config apply');
    session = recordPrediction(session, null);
    expect(recordPrediction(session, round.fault)).toBe(session);
    expect(session.rounds[index].prediction).toBe(guess);
    expect(progress().repaired).toBe(index + 1);
    expect(progress().canAdvance).toBe(index < 3);
    if (index < 3) expect(progress().score).toBeUndefined();
    else expect(progress().score).toEqual({answered: 3, correct: 2, accuracy: 67, skipped: 1});
    sim = buildSim(lab, session.rounds[index]);
    expect(progress()).toEqual({repaired: index, total: 4, canAdvance: false});
  }
});

it('distinguishes no answers from zero correct guesses', () => {
  const set = {...startMixed(target, () => 0.99), index: 3};
  const score = mixedProgress(set, {complete: true}).score!;
  expect(score).toEqual({answered: 0, correct: 0, skipped: 4, accuracy: undefined});
  const wrong = recordPrediction(set, 'missing-peer');
  expect(mixedProgress(wrong, {complete: true}).score).toEqual({answered: 1, correct: 0, skipped: 3, accuracy: 0});
});
