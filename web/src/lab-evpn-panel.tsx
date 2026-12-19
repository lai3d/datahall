// The EVPN exercises of the practice lab. Bridged, two hosts share a subnet across a VXLAN tunnel; routed, each has a
// subnet of its own and the leaves route between them in a tenant VRF. Either way the goal is a ping between them
import {tr} from './i18n.ts';
import {checkEvpn, TENANT} from './lab-evpn.ts';
import type {Net, Sim} from './lab-sim.ts';

export function EvpnExercise({sim, net, inspect, next}: {sim: Sim; net: Net; inspect(node: string, cmd: string): void; next(): void}){
  const c = checkEvpn(sim, net);
  if (!c.from) return null;
  const routed = !!sim.overlay?.vrf;
  const vars = {from: c.from, to: c.to, name: c.dst, round: c.round, rounds: c.rounds, vrf: TENANT.name};
  return <>
    <p id="simGoal" role="status" data-complete={c.complete}>{routed ? tr(c.complete ? 'simEvpnL3Done' : 'simEvpnL3Goal', vars) : tr(c.complete ? 'simEvpnDone' : 'simEvpnGoal', vars)}</p>
    <div id="simChecks" className="row">
      <button type="button" data-ok={c.complete} onClick={() => inspect(c.from, `ping ${c.dst}`)}>{tr('simEvpnPing', vars)}</button>
      {c.leaves.map(leaf => routed
        ? <button type="button" key={leaf} onClick={() => inspect(leaf, `nv show vrf ${TENANT.name} router rib ipv4 route`)}>{tr('simEvpnRoutes', {name: leaf, vrf: TENANT.name})}</button>
        : <button type="button" key={leaf} onClick={() => inspect(leaf, 'nv show evpn vni')}>{tr('simEvpnVni', {name: leaf})}</button>)}
      <button type="button" id="simEvpnNext" onClick={next}>{tr('simEvpnNext')}</button>
    </div>
    {!c.complete && <details>
      <summary>{tr('simHint')}</summary>
      <p>{tr(routed ? 'simEvpnL3Hint' : 'simEvpnHint')}</p>
    </details>}
    <p className="sub">{tr(routed ? 'simEvpnL3Limits' : 'simEvpnLimits')}</p>
  </>;
}
