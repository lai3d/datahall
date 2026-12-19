// A mixed set only schedules blind rounds. The simulator still verifies each repair live.
import type {Challenge} from './lab-config.ts';
import type {LabLink} from './lab-export.ts';
import type {checkRepair} from './lab-sim.ts';

type BlindRound = Extract<Challenge, {mode: 'route-challenge' | 'peer-challenge'}>;
export type Prediction = BlindRound['fault'];
type Round = BlindRound & {prediction?: Prediction | null};
export interface MixedSession {rounds: Round[]; index: number}

export function startMixed(target: LabLink, random = Math.random): MixedSession{
  const rounds: Round[] = [
    {mode: 'route-challenge', fault: 'forward-route', target},
    {mode: 'route-challenge', fault: 'missing-route', target},
    {mode: 'peer-challenge', fault: 'missing-peer', target},
    {mode: 'peer-challenge', fault: 'missing-local-as', target},
  ];
  for (let i = rounds.length - 1; i > 0; i--){
    const j = Math.floor(random() * (i + 1));
    [rounds[i], rounds[j]] = [rounds[j], rounds[i]];
  }
  return {rounds, index: 0};
}

// null means the answer was revealed before a prediction. Retrying cannot change that score.
export function recordPrediction(session: MixedSession, prediction: Prediction | null): MixedSession{
  const {rounds, index} = session;
  if (rounds[index].prediction !== undefined) return session;
  return {index, rounds: rounds.map((r, i) => i === index ? {...r, prediction} : r)};
}

export function mixedProgress({rounds, index}: MixedSession, {complete}: Pick<ReturnType<typeof checkRepair>, 'complete'>){
  const repaired = index + Number(complete);
  const total = rounds.length;
  const canAdvance = complete && repaired < total;
  if (repaired < total) return {repaired, total, canAdvance};
  const answered = rounds.filter(r => r.prediction).length;
  const correct = rounds.filter(r => r.prediction === r.fault).length;
  const accuracy = answered ? Math.round(100 * correct / answered) : undefined;
  return {repaired, total, canAdvance, score: {answered, correct, accuracy, skipped: total - answered}};
}
