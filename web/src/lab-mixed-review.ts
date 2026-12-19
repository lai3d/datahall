import {getLang, tr} from './i18n.ts';
import {starterLabUrl} from './lab-config.ts';
import {mixedScore, type mixedProgress, type MixedSession} from './lab-mixed.ts';
import {diagnosisOptions} from './lab-review.ts';

type Rounds = MixedSession['rounds'];

// Use the same localized fields for the table and plain text. Never serialize the target or terminal.
export function mixedResult({mode, fault, prediction}: Rounds[number]){
  const choices = diagnosisOptions(mode);
  const choice = choices.find(c => c.value === prediction);
  const correct = choice && choice.value === fault;
  return {
    diagnosis: choice?.label ?? '—',
    cause: choices.find(c => c.value === fault)!.label,
    verdict: tr(!choice ? 'simSkipped' : correct ? 'simCorrect' : 'simIncorrect'),
    correct,
  };
}

export function scoreText(score: ReturnType<typeof mixedScore>){
  return score.accuracy === undefined ? tr('simNoneAnswered', {n: score.skipped}) : tr('simAccuracy', {...score, accuracy: score.accuracy});
}

function setSummary(rounds: Rounds, title: string){
  return [
    `${title} · ${tr('simRepaired')} ${rounds.length}/${rounds.length}`,
    scoreText(mixedScore(rounds)),
    ['#', tr('simFirstDiagnosis'), tr('simOriginalFault'), tr('simVerdict'), tr('simRepairResult')].join(' | '),
    ...rounds.map((round, i) => {
      const {diagnosis, cause, verdict} = mixedResult(round);
      return [i + 1, diagnosis, cause, verdict, tr('simRepairVerified')].join(' | ');
    }),
  ].join('\n');
}

// A score exists only while the last repair passes. Hide both sets during an unfinished follow-up.
export function mixedDebrief({rounds, original}: MixedSession, progress: ReturnType<typeof mixedProgress>){
  if (!progress.score) return;
  return (href: string) => [
    'DataHall · ' + tr('simMixed'),
    setSummary(original ?? rounds, tr('simOriginalSet')),
    ...(original ? [setSummary(rounds, tr('simRetrySet'))] : []),
    tr('simMixedLink') + '\n' + starterLabUrl(href, getLang(), 'mixed'),
  ].join('\n\n');
}
