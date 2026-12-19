// A mixed set only schedules blind rounds. The simulator still verifies each repair live.
import type {Challenge} from './lab-config.ts';
import type {LabLink} from './lab-export.ts';
import type {checkRepair} from './lab-sim.ts';

type BlindRound = Extract<Challenge, {mode: 'route-challenge' | 'peer-challenge'}>;
export type Prediction = BlindRound['fault'];
type Round = BlindRound & {prediction?: Prediction | null};
export interface MixedSession {rounds: readonly Round[]; index: number; original?: readonly Round[]}

export function startMixed(target: LabLink, random = Math.random): MixedSession{
  return shuffled([
    {mode: 'route-challenge', fault: 'forward-route', target},
    {mode: 'route-challenge', fault: 'missing-route', target},
    {mode: 'peer-challenge', fault: 'missing-peer', target},
    {mode: 'peer-challenge', fault: 'missing-local-as', target},
  ], random);
}

function shuffled(rounds: Round[], random: () => number): MixedSession{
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
  return {...session, rounds: rounds.map((r, i) => i === index ? {...r, prediction} : r)};
}

export function mixedScore(rounds: readonly Round[]){
  const answered = rounds.filter(r => r.prediction).length;
  const correct = rounds.filter(r => r.prediction === r.fault).length;
  const accuracy = answered ? Math.round(100 * correct / answered) : undefined;
  return {answered, correct, accuracy, skipped: rounds.length - answered};
}

export function mixedProgress({rounds, index, original}: MixedSession, {complete}: Pick<ReturnType<typeof checkRepair>, 'complete'>){
  const repaired = index + Number(complete);
  const total = rounds.length;
  const canAdvance = complete && repaired < total;
  if (repaired < total) return {repaired, total, canAdvance};
  const score = mixedScore(rounds);
  // Offer one follow-up only after live verification. Draw on click so re-renders never reshuffle it.
  const retry = !original && score.correct < total ? (random = Math.random): MixedSession => {
    const missed = rounds.filter(r => r.prediction !== r.fault).map(({prediction, ...round}) => round);
    return {...shuffled(missed, random), original: rounds};
  } : undefined;
  return {repaired, total, canAdvance, score, retry};
}
