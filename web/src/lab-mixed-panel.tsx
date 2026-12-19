import {tr} from './i18n.ts';
import type {mixedProgress, MixedSession, Prediction} from './lab-mixed.ts';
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

export function MixedResults({session, progress}: {session: MixedSession; progress: ReturnType<typeof mixedProgress>}){
  const {repaired, total, score} = progress;
  return <div id="simMixedProgress">
    <div className="row" role="status">
      <strong>{tr('simRoundProgress', {n: session.index + 1, total, repaired})}</strong>
      <progress value={repaired} max={total} aria-label={tr('simRepaired')} />
    </div>
    {score ? <table id="simMixedResults">
      <caption>{score.accuracy === undefined ? tr('simNoneAnswered') : tr('simAccuracy', {...score, accuracy: score.accuracy})}</caption>
      <thead><tr><th scope="col">#</th><th scope="col">{tr('simFirstDiagnosis')}</th>
        <th scope="col">{tr('simOriginalFault')}</th><th scope="col">{tr('simVerdict')}</th></tr></thead>
      <tbody>{session.rounds.map(({mode, fault, prediction}, i) => {
        const choices = diagnosisOptions(mode);
        const correct = prediction === fault;
        return <tr key={fault}>
          <th scope="row">{i + 1}</th>
          <td>{choices.find(c => c.value === prediction)?.label ?? '—'}</td>
          <td>{choices.find(c => c.value === fault)!.label}</td>
          <td data-pass={prediction ? correct : undefined}>{tr(!prediction ? 'simSkipped' : correct ? 'simCorrect' : 'simIncorrect')}</td>
        </tr>;
      })}</tbody>
    </table> : <p className="sub">{tr('simMixedReset')}</p>}
  </div>;
}
