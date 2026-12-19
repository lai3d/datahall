import {tr} from './i18n.ts';
import {FIRST_PING, NEIGHBORS, type FirstNetwork, type FirstStep} from './lab-first-checks.ts';

const steps = ['neighbors', 'ping', 'cut', 'compare', 'repeat', 'restore'] as const;

export function FirstChecks({network, step, change, inspect, toggle}: {
  network: FirstNetwork; step?: FirstStep; change(step?: FirstStep): void;
  inspect(command: string): void; toggle(link: number): void;
}){
  if (!step) return <button type="button" id="simFirstStart" onClick={() => change('neighbors')}>{tr('simFirstStart')}</button>;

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
    <div className="row">
      {(step === 'cut' || step === 'restore' || (blocked && cut)) ?
        <button type="button" id="simFirstLink" onClick={() => toggle(network.link)}>
          {tr(cut ? 'simFirstReconnect' : 'simFirstDisconnect', {port: primaryPort})}
        </button> :
        !blocked && !done && <button type="button" id="simFirstProbe" onClick={() => inspect(command)}>{command}</button>}
      <button type="button" id="simFirstExit" className="link" onClick={() => change()}>
        {tr(done ? 'simFirstFinish' : cut ? 'simFirstLeaveCut' : 'simFirstExit')}
      </button>
    </div>
  </section>;
}
