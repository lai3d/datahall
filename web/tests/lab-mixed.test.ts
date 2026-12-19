import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {REDISTRIBUTE, repairLink, starterCaseId, starterMode} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {mixedProgress, mixedScore, recordPrediction, startMixed} from '../src/lab-mixed.ts';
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

it('selects only missed faults for all 81 combinations of correct, wrong and skipped diagnoses', () => {
  const {rounds} = startMixed(target, () => 0.99);
  for (let combination = 0; combination < 3 ** rounds.length; combination++){
    const missed = [];
    let session = {rounds, index: 0};
    for (const [index, round] of rounds.entries()){
      const outcome = Math.floor(combination / 3 ** index) % 3;
      const other = rounds.find(r => r.mode === round.mode && r.fault !== round.fault)!;
      session = recordPrediction({...session, index}, outcome === 0 ? round.fault : outcome === 1 ? other.fault : null);
      if (outcome !== 0) missed.push(round);
      expect(mixedProgress(session, {complete: false}).retry).toBeUndefined();
      if (index < 3) expect(mixedProgress(session, {complete: true}).retry).toBeUndefined();
    }
    const {retry} = mixedProgress(session, {complete: true});
    if (!missed.length){
      expect(retry).toBeUndefined();
      continue;
    }
    const followUp = retry!(() => 0.99);
    expect(followUp.rounds).toEqual(missed);
    expect(followUp.index).toBe(0);
    expect(followUp.original).toEqual(session.rounds);
    for (const round of followUp.rounds){
      expect(round.prediction).toBeUndefined();
      const sim = buildSim(lab, round);
      expect(checkRepair(sim, solve(sim, START), round.target).complete).toBe(false);
    }
  }
});

it('reshuffles missed rounds and keeps scores separate through a retry, regression and fresh set', () => {
  let first = startMixed(target, () => 0.99);
  first = recordPrediction(first, 'missing-route');
  first = recordPrediction({...first, index: 1}, 'missing-route');
  first = recordPrediction({...first, index: 2}, null);
  first = recordPrediction({...first, index: 3}, 'missing-local-as');
  const before = mixedProgress(first, {complete: true});
  const missed = before.retry!(() => 0);
  expect(missed.rounds.map(r => r.fault)).toEqual(['missing-peer', 'forward-route']);
  let second = recordPrediction(missed, 'missing-peer');
  expect(recordPrediction(second, 'missing-local-as')).toBe(second);
  expect(mixedProgress(second, {complete: true})).toEqual({repaired: 1, total: 2, canAdvance: true});
  second = recordPrediction({...second, index: 1}, 'missing-route');
  const after = mixedProgress(second, {complete: true});
  expect(after.score).toEqual({answered: 2, correct: 1, accuracy: 50, skipped: 0});
  expect(after.retry).toBeUndefined();
  expect(mixedProgress(second, {complete: false}).score).toBeUndefined();
  expect(mixedScore(second.original!)).toEqual({answered: 3, correct: 2, accuracy: 67, skipped: 1});
  expect(mixedScore(first.rounds)).toEqual(before.score);
  expect(startMixed(target).original).toBeUndefined();
});

it('offers a single skipped round even when every submitted prediction was correct', () => {
  let first = startMixed(target);
  for (const [index, round] of first.rounds.entries()){
    first = recordPrediction({...first, index}, index === 1 ? null : round.fault);
  }
  const {score, retry} = mixedProgress(first, {complete: true});
  expect(score?.accuracy).toBe(100);
  const single = retry!();
  expect(single.rounds).toHaveLength(1);
  expect(single.rounds[0].fault).toBe(first.rounds[1].fault);
  expect(mixedProgress(single, {complete: false}).score).toBeUndefined();
  const done = mixedProgress(recordPrediction(single, null), {complete: true});
  expect(done.canAdvance).toBe(false);
  expect(done.score).toEqual({answered: 0, correct: 0, skipped: 1, accuracy: undefined});
  expect(done.retry).toBeUndefined();
});
