import {tr} from './i18n.ts';
import type {Lab} from './lab-export.ts';
import {GuideDiagnostics} from './lab-guide-diagnostics.tsx';
import {UplinkChecks} from './lab-uplink-panel.tsx';
import type {UplinkDrill} from './lab-uplinks.ts';
import {FIRST_PING, FIRST_TRACE, NEIGHBORS, type FirstNetwork, type FirstWalk} from './lab-first-checks.ts';

const steps = ['neighbors', 'ping', 'cut', 'compare', 'repeat', 'restore'] as const;

function TraceComparison({walk}: {walk: FirstWalk}){
  if (!walk.before && !walk.after) return null;
  return <div id="simFirstPaths" role="status">
    <dl>
      {(['before', 'after'] as const).map(phase => {
        const sample = walk[phase];
        return sample && <div key={phase} data-phase={phase}>
          <dt>{tr(phase === 'before' ? 'simFirstBefore' : 'simFirstAfter')}</dt>
          <dd>leaf01{sample.hops.map((hop, i) => <span key={i}> → <strong>{hop.node}</strong> ({hop.ip})</span>)}</dd>
          <dd>{tr('simFirstPeers')} · {sample.peers.join(', ')}</dd>
        </div>;
      })}
    </dl>
    <p>{tr('simFirstTraceHint')}</p>
  </div>;
}

export function FirstChecks({lab, network, walk, change, inspect, toggle}: {
  lab: Lab; network: FirstNetwork; walk?: FirstWalk | UplinkDrill; change(walk?: FirstWalk | UplinkDrill): void;
  inspect(node: string, command: string): void; toggle(link: number): void;
}){
  const startUplinks = () => change({rows: []});
  if (!walk) return <div className="row" id="simGuides">
    <button type="button" id="simFirstStart" onClick={() => change({step: 'neighbors'})}>{tr('simFirstStart')}</button>
    <button type="button" id="simUplinkStart" onClick={startUplinks}>{tr('simUplinkTitle')}</button>
  </div>;
  if ('rows' in walk) return <UplinkChecks lab={lab} network={network} drill={walk} toggle={toggle} inspect={inspect} change={change} />;

  const {step} = walk;
  const {primaryPort, backupPort, cut} = network;
  const blocked = step === 'neighbors' && !network.both;
  const done = step === 'done';
  const message = () => {
    if (blocked) return tr('simFirstBlocked');
    switch (step){
      case 'neighbors': return tr('simFirstNeighbors');
      case 'ping': return tr('simFirstPing', {from: primaryPort, to: backupPort});
      case 'cut': return tr('simFirstCut');
      case 'compare': return tr('simFirstCompare');
      case 'repeat': return tr('simFirstRepeat', {from: primaryPort, to: backupPort});
      case 'restore': return tr('simFirstRestore');
      case 'done': return tr('simFirstDone');
    }
  };
  const command = step === 'neighbors' || step === 'compare' ? NEIGHBORS : FIRST_PING;
  return <section id="simFirst" aria-labelledby="simFirstTitle" data-step={blocked ? 'blocked' : step}>
    <div role="status">
      <strong id="simFirstTitle">{tr('simFirstTitle')}{!done && !blocked && ` · ${steps.indexOf(step) + 1}/${steps.length}`}</strong>
      <p>{message()}</p>
    </div>
    {blocked && <GuideDiagnostics network={network} inspect={inspect} />}
    {(step === 'cut' || step === 'restore') && <div className="row">
      <span>{tr(step === 'cut' ? 'simFirstTraceBefore' : 'simFirstTraceAfter')}</span>
      <button type="button" className="link" id="simFirstTrace" onClick={() => inspect('leaf01', FIRST_TRACE)}>{FIRST_TRACE}</button>
    </div>}
    <TraceComparison walk={walk} />
    {done && <p className="sub" id="simFirstNextHint">{tr('simFirstNextHint')}</p>}
    <div className="row">
      {(step === 'cut' || step === 'restore' || (blocked && cut)) ?
        <button type="button" id="simFirstLink" onClick={() => toggle(network.link)}>
          {tr(cut ? 'simFirstReconnect' : 'simFirstDisconnect', {port: primaryPort})}
        </button> :
        !blocked && !done && <button type="button" id="simFirstProbe" onClick={() => inspect('leaf01', command)}>{command}</button>}
      {done && <button type="button" id="simFirstNext" aria-describedby="simFirstNextHint" onClick={startUplinks}>
        {tr('simFirstNext')}
      </button>}
      <button type="button" id="simFirstExit" className="link" onClick={() => change()}>
        {tr(done ? 'simFirstFinish' : cut ? 'simFirstLeaveCut' : 'simFirstExit')}
      </button>
    </div>
  </section>;
}
