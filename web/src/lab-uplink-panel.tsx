import {tr} from './i18n.ts';
import type {Lab} from './lab-export.ts';
import {FIRST_PING, NEIGHBORS, type FirstNetwork} from './lab-first-checks.ts';
import {routeCommand} from './lab-review.ts';
import {nextUplink, pathCounts, quizResult, startUplinkQuiz, uplinkPhase, type UplinkDrill, type UplinkQuiz} from './lab-uplinks.ts';

const hints = {
  blocked: 'simFirstBlocked', baseline: 'simUplinkBaseline', degraded: 'simUplinkDegraded',
  outage: 'simUplinkOutage', reachable: 'simUplinkReachable', done: 'simUplinkDone',
} as const;
const labels = ['simUplinkInitial', 'simUplinkOneDown', 'simUplinkBothDown', 'simUplinkOneBack', 'simUplinkBothBack'] as const;

function Quiz({network, quiz, update, next}: {
  network: FirstNetwork; quiz: UplinkQuiz; update(quiz: UplinkQuiz): void; next(): void;
}){
  const {example, choice} = quiz, result = quizResult(quiz);
  const options = ['simQuizNone', 'simQuizSingle', 'simQuizBoth'] as const;
  return <form id="simUplinkQuiz" onSubmit={event => {
    event.preventDefault();
    if (!result && choice !== undefined) update({...quiz, submitted: true});
  }}>
    <strong id="simUplinkTitle">{tr('simQuizTitle')}</strong>
    <p>{tr('simQuizIntro')}</p>
    <dl>
      <dt>{tr('simUplinkBgp')}</dt>
      <dd>{network.primaryPort} {example.primaryUp ? 'established' : 'idle'} · {network.backupPort} {example.backupUp ? 'established' : 'idle'}</dd>
      <dt>{network.dst}/32</dt>
      <dd id="simQuizRoute">{example.peers.length ? tr('simUplinkVia') + ' · ' + example.peers.join(', ') : tr('simUplinkNoRoute')}</dd>
      <dt>{FIRST_PING}</dt>
      <dd>{tr(example.replied ? 'simPingOk' : 'simPingFail')}</dd>
    </dl>
    <fieldset key={example.peers.length} disabled={quiz.submitted}>
      <legend>{tr('simQuizQuestion')}</legend>
      {pathCounts.map(count => <label key={count}>
        <input type="radio" name="paths" value={count} checked={choice === count}
          autoFocus={count === (choice ?? pathCounts[0])} onChange={() => update({...quiz, choice: count})} />
        {tr(options[count])}
      </label>)}
    </fieldset>
    <div role="status">
      {result && <p id="simQuizResult" data-correct={result.correct}>
        <strong>{tr(result.correct ? 'simCorrect' : 'simIncorrect')}</strong>
        <span> · {!result.correct && tr('simQuizAnswer') + ' · '}{tr(options[result.paths])}</span>
        <br />{result.paths === 2 ? tr('simQuizBothWhy') : result.paths === 1
          ? tr('simQuizSingleWhy', {spine: example.peers[0]}) : tr('simQuizNoneWhy')}
      </p>}
    </div>
    <div className="row">
      {result ? <button type="button" id="simQuizNext" onClick={next}>{tr('simQuizNext')}</button>
        : <button type="submit" id="simQuizSubmit" disabled={choice === undefined}>{tr('simQuizSubmit')}</button>}
      <button type="button" className="link" id="simQuizBack" onClick={() => update({...quiz, open: false})}>{tr('simQuizBack')}</button>
    </div>
  </form>;
}

export function UplinkChecks({lab, network, drill, toggle, inspect, change}: {
  lab: Lab; network: FirstNetwork; drill: UplinkDrill; toggle(link: number): void; inspect(command: string): void; change(drill?: UplinkDrill): void;
}){
  const {rows} = drill, phase = uplinkPhase(drill), action = nextUplink(drill, network);
  const prefix = network.dst + '/32';
  const start = () => change(startUplinkQuiz(drill, lab, network));
  if (drill.quiz?.open) return <section id="simUplinks" data-phase="quiz" aria-labelledby="simUplinkTitle">
    <Quiz network={network} quiz={drill.quiz} update={quiz => change({...drill, quiz})} next={start} />
  </section>;
  return <section id="simUplinks" data-phase={phase} aria-labelledby="simUplinkTitle">
    <div role="status">
      <strong id="simUplinkTitle">{tr('simUplinkTitle')}</strong>
      <p>{tr(hints[phase])}</p>
    </div>
    {rows.length > 0 && <table>
      <caption>leaf01 → leaf02 · {prefix}</caption>
      <thead><tr>
        <th scope="col">{tr('simUplinkStage')}</th>
        <th scope="col">BGP {network.primaryPort}</th>
        <th scope="col">BGP {network.backupPort}</th>
        <th scope="col">{tr('simUplinkVia')}</th>
        <th scope="col">ping</th>
      </tr></thead>
      <tbody>{rows.map((r, i) => <tr key={labels[i]}>
        <th scope="row">{tr(labels[i])}</th>
        <td>{r.primaryUp ? 'established' : 'idle'}</td>
        <td>{r.backupUp ? 'established' : 'idle'}</td>
        <td>{r.peers.join(', ') || tr('simUplinkNoRoute')}</td>
        <td data-ok={r.replied}>{tr(r.replied ? 'simPingOk' : 'simPingFail')}</td>
      </tr>)}</tbody>
    </table>}
    <div className="row">
      <span className="sub">{tr('simUplinkInspect')}</span>
      <button type="button" id="simUplinkBgp" className="link" onClick={() => inspect(NEIGHBORS)}>{tr('simUplinkBgp')}</button>
      <button type="button" id="simUplinkRoute" className="link" onClick={() => inspect(routeCommand(prefix))}>{tr('simUplinkRoute')}</button>
      <button type="button" id="simUplinkPing" className="link" onClick={() => inspect(FIRST_PING)}>{FIRST_PING}</button>
    </div>
    <div className="row">
      {action && <button type="button" id="simUplinkLink" onClick={() => toggle(action.link)}>
        {tr(action.reconnect ? 'simUplinkReconnect' : 'simUplinkDisconnect', action)}
      </button>}
      {phase === 'done' && <button type="button" id="simQuizStart" onClick={start}>
        {tr(drill.quiz ? 'simQuizResume' : 'simQuizStart')}
      </button>}
      <button type="button" id="simUplinkExit" className="link" onClick={() => change()}>
        {tr(network.cut || network.backupCut ? 'simUplinkLeave' : 'simFirstFinish')}
      </button>
    </div>
  </section>;
}
