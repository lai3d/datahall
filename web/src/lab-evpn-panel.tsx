// The EVPN exercise of the practice lab: two hosts share a subnet across a VXLAN tunnel, and the goal is a ping between them
import {tr} from './i18n.ts';
import {checkEvpn} from './lab-evpn.ts';
import type {Net, Sim} from './lab-sim.ts';

export function EvpnExercise({sim, net, inspect, next}: {sim: Sim; net: Net; inspect(node: string, cmd: string): void; next(): void}){
  const c = checkEvpn(sim, net);
  if (!c.from) return null;
  const vars = {from: c.from, to: c.to, name: c.dst, round: c.round, rounds: c.rounds};
  return <>
    <p id="simGoal" role="status" data-complete={c.complete}>{tr(c.complete ? 'simEvpnDone' : 'simEvpnGoal', vars)}</p>
    <div id="simChecks" className="row">
      <button type="button" data-ok={c.complete} onClick={() => inspect(c.from, `ping ${c.dst}`)}>{tr('simEvpnPing', vars)}</button>
      {c.leaves.map(leaf => <button type="button" key={leaf} onClick={() => inspect(leaf, 'nv show evpn vni')}>{tr('simEvpnVni', {name: leaf})}</button>)}
      <button type="button" id="simEvpnNext" onClick={next}>{tr('simEvpnNext')}</button>
    </div>
    {!c.complete && <details>
      <summary>{tr('simHint')}</summary>
      <p>{tr('simEvpnHint')}</p>
    </details>}
    <p className="sub">{tr('simEvpnLimits')}</p>
  </>;
}
