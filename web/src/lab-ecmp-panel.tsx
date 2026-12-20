import {useMemo} from 'react';
import {tr} from './i18n.ts';
import {checkEcmp, ecmpBaseline} from './lab-ecmp.ts';
import {GuideDiagnostics, GuideProbes} from './lab-guide-diagnostics.tsx';
import {bgpPrefixProbe} from './lab-review.ts';
import type {Net, Sim, SimState} from './lab-sim.ts';

export function EcmpExercise({sim, net, state, inspect}: {
  sim: Sim; net: Net; state: SimState; inspect(node: string, command: string): void;
}){
  const initial = useMemo(() => ecmpBaseline(sim.lab), [sim.lab]);
  const {network, prefix, changes, reading, complete} = useMemo(() => checkEcmp(sim, net, state), [sim, net, state]);
  const bgp = bgpPrefixProbe('leaf01', prefix);
  const goal = complete ? 'simEcmpDone' : network.both && changes.length ? 'simEcmpOffPlan' : 'simEcmpGoal';
  return <section id="simEcmp" data-complete={complete} aria-labelledby="simEcmpTitle">
    <strong id="simEcmpTitle">{tr('simEcmpTitle')}</strong>
    <p id="simGoal" role="status" data-complete={complete}>{tr(goal)}</p>
    <table>
      <caption>leaf01 → leaf02 · {prefix}</caption>
      <thead><tr>
        <th scope="col">{tr('simUplinkStage')}</th>
        <th scope="col">{tr('simEcmpLearned')}</th>
        <th scope="col">{tr('simUplinkVia')}</th>
        <th scope="col">ping</th>
      </tr></thead>
      <tbody>{[initial, reading].map(({learned, peers, replied}, i) => <tr key={i}>
        <th scope="row">{tr(i === 0 ? 'simUplinkInitial' : 'simCurrent')}</th>
        <td>{learned}</td>
        <td>{peers.join(', ') || tr('simUplinkNoRoute')}</td>
        <td data-ok={replied}>{tr(replied ? 'simPingOk' : 'simPingFail')}</td>
      </tr>)}</tbody>
    </table>
    {network.blockers.length ? <GuideDiagnostics network={network} inspect={inspect} /> : <>
      <button type="button" className="link" onClick={() => inspect(bgp.node, bgp.command)}>{bgp.label}</button>
      <GuideProbes network={network} inspect={inspect} />
    </>}
    {changes.length > 0 && <details id="simEcmpHint">
      <summary>{tr('simEcmpHint')}</summary>
      {changes.map(({node, value, planned}) => <div key={node}>
        <button type="button" className="link" onClick={() => inspect(node, 'nv show router bgp')}>
          {tr('simInspectLocalAs', {name: node})}
        </button> · {value ?? tr('simAsUnset')} → {planned}
        <code>nv set router bgp autonomous-system {planned}</code>
      </div>)}
      <p>{tr('simEcmpApply')}</p>
    </details>}
  </section>;
}

export function EcmpPreviewRows({current, projected}: {current: ReturnType<typeof checkEcmp>; projected: ReturnType<typeof checkEcmp>}){
  const states = [current, projected];
  return <>
    <tr>
      <th scope="row">{tr('simEcmpLearned')} · {current.prefix}</th>
      {states.map(({reading}, i) => <td key={i}>{reading.learned}</td>)}
    </tr>
    <tr>
      <th scope="row">{tr('simUplinkVia')}</th>
      {states.map(({reading}, i) => <td key={i} data-pass={reading.peers.length === 2}>
        {reading.peers.join(', ') || tr('simUplinkNoRoute')}
      </td>)}
    </tr>
    <tr>
      <th scope="row">Ping · leaf01 → leaf02</th>
      {states.map(({reading}, i) => <td key={i} data-pass={reading.replied}>{tr(reading.replied ? 'simPingOk' : 'simPingFail')}</td>)}
    </tr>
    <tr>
      <th scope="row">{tr('simEcmpAsPlan')}</th>
      {states.map(({matching, total}, i) => <td key={i} data-pass={matching === total}>{matching}/{total}</td>)}
    </tr>
    <tr>
      <th scope="row">{tr('simEcmpRequirements')}</th>
      {states.map(({complete}, i) => <td key={i} data-pass={complete}>{tr(complete ? 'simEcmpMet' : 'simEcmpUnmet')}</td>)}
    </tr>
  </>;
}
