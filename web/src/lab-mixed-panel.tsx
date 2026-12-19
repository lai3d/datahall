import {tr} from './i18n.ts';
import {mixedScore, type mixedProgress, type MixedSession, type Prediction} from './lab-mixed.ts';
import {diagnosisOptions} from './lab-review.ts';

export function MixedDiagnosis({session, choose}: {session: MixedSession; choose(value: Prediction): void}){
  const {mode, prediction} = session.rounds[session.index];
  const choices = diagnosisOptions(mode);
  return <div id="simMixedDiagnosis" role="group" aria-label={tr('simFirstDiagnosis')}>
    {prediction === undefined ? <>
      <p className="sub">{tr('simChooseOnce')}</p>
      <div className="row">
        {choices.map(({value, label}) => <button type="button" key={value} value={value} onClick={() => choose(value)}>{label}</button>)}
      </div>
    </> : <p role="status">{tr('simFirstDiagnosis')} · {choices.find(c => c.value === prediction)?.label ?? tr('simSkipped')}</p>}
  </div>;
}

function scoreText(score: ReturnType<typeof mixedScore>){
  return score.accuracy === undefined ? tr('simNoneAnswered') : tr('simAccuracy', {...score, accuracy: score.accuracy});
}

function ResultsTable({id, rounds, caption}: {id: string; rounds: MixedSession['rounds']; caption: string}){
  return <table id={id} className="sim-results">
    <caption>{caption}</caption>
    <thead><tr><th scope="col">#</th><th scope="col">{tr('simFirstDiagnosis')}</th>
      <th scope="col">{tr('simOriginalFault')}</th><th scope="col">{tr('simVerdict')}</th></tr></thead>
    <tbody>{rounds.map(({mode, fault, prediction}, i) => {
      const choices = diagnosisOptions(mode);
      const correct = prediction === fault;
      return <tr key={fault}>
        <th scope="row">{i + 1}</th>
        <td>{choices.find(c => c.value === prediction)?.label ?? '—'}</td>
        <td>{choices.find(c => c.value === fault)!.label}</td>
        <td data-pass={prediction ? correct : undefined}>{tr(!prediction ? 'simSkipped' : correct ? 'simCorrect' : 'simIncorrect')}</td>
      </tr>;
    })}</tbody>
  </table>;
}

export function MixedResults({session, progress, retry}: {
  session: MixedSession; progress: ReturnType<typeof mixedProgress>; retry(): void;
}){
  const {repaired, total, score} = progress;
  const {original, rounds} = session;
  const prior = original && tr('simOriginalSet') + ' · ' + scoreText(mixedScore(original));
  return <div id="simMixedProgress">
    {original && (score ? <details id="simOriginalScore">
      <summary>{prior}</summary>
      <ResultsTable id="simOriginalResults" rounds={original} caption={tr('simOriginalSet')} />
    </details> : <p id="simOriginalScore" className="sub">{prior}</p>)}
    <div className="row" role="status">
      <strong>{original && tr('simRetrySet') + ' · '}{tr('simRoundProgress', {n: session.index + 1, total, repaired})}</strong>
      <progress value={repaired} max={total} aria-label={tr('simRepaired')} />
    </div>
    {score ? <>
      <ResultsTable id="simMixedResults" rounds={rounds}
        caption={tr(original ? 'simRetrySet' : 'simOriginalSet') + ' · ' + scoreText(score)} />
      {progress.retry && <button type="button" id="simRetryMissed" onClick={retry}>
        {tr('simRetryMissed', {n: total - score.correct})}
      </button>}
    </> : <p className="sub">{tr('simMixedReset')}</p>}
  </div>;
}
