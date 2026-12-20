import {tr} from './i18n.ts';
import type {checkEcmp} from './lab-ecmp.ts';
import {ecmpTable, type EcmpComparison} from './lab-ecmp-review.ts';
import {GuideDiagnostics, GuideProbes} from './lab-guide-diagnostics.tsx';
import {bgpPrefixProbe} from './lab-review.ts';

export function EcmpExercise({comparison, inspect}: {
  comparison: EcmpComparison; inspect(node: string, command: string): void;
}){
  const {network, prefix, changes, complete} = comparison.current;
  const {caption, columns, records} = ecmpTable(comparison);
  const bgp = bgpPrefixProbe('leaf01', prefix);
  const goal = complete ? 'simEcmpDone' : network.both && changes.length ? 'simEcmpOffPlan' : 'simEcmpGoal';
  return <section id="simEcmp" data-complete={complete} aria-labelledby="simEcmpTitle">
    <strong id="simEcmpTitle">{tr('simEcmpTitle')}</strong>
    <p id="simGoal" role="status" data-complete={complete}>{tr(goal)}</p>
    <table>
      <caption>{caption}</caption>
      <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{records.map(({stage, learned, hops, ping, replied}) => <tr key={stage}>
        <th scope="row">{stage}</th>
        <td>{learned}</td>
        <td>{hops}</td>
        <td data-ok={replied}>{ping}</td>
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
