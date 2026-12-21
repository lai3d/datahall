import type {FabricBundle, SwitchAnchor} from './fabric-links.ts';
import {equipmentName} from './grid.ts';
import {overLineRate, trafficAt, type TrafficPattern, type TrafficProfile} from './fabric-traffic.ts';
import {tr} from './i18n.ts';

export interface TrafficChoice {pattern: TrafficPattern; percent: number}

function format(n: number){
  return Number(n.toFixed(2)).toString();
}

function percentText(value: number){
  // Never round a small overload down to a reassuring 100%.
  return overLineRate(value) && value < 100.005 ? '>100%' : format(value) + '%';
}

function anchorText(anchor: SwitchAnchor){
  return equipmentName(anchor) + ' / ' + tr('trafficSlot', {n: anchor.slot});
}

export function TrafficPanel({before, after, gbps, label, choice, change, path, follow, linksEnabled, setFollow}: {
  before: TrafficProfile; after: TrafficProfile | null; gbps: number; label(index: number): string;
  choice: TrafficChoice; change(next: TrafficChoice): void;
  path?: FabricBundle; follow: boolean; linksEnabled: boolean; setFollow(enabled: boolean): void;
}){
  const {pattern, percent} = choice;
  if (before.kind !== 'routed') return <p className="sub">{tr(before.kind === 'local' ? 'trafficLocal' : 'trafficDisconnected')}</p>;

  function reading(profile: TrafficProfile){
    if (profile.kind !== 'routed') return null;
    const {busiest, receiver, safePercent} = profile;
    const {demand, capacity, trunkPercent, receivePercent, overloaded} = trafficAt(profile, percent, gbps);
    return {
      overloaded, safePercent,
      route: percent ? label(busiest.from) + ' → ' + label(busiest.to) : '—',
      load: format(demand) + ' / ' + capacity,
      trunk: percentText(trunkPercent),
      receive: percentText(receivePercent),
      limit: safePercent + '%',
      reason: receivePercent > trunkPercent ? tr('trafficReceiver', {name: label(receiver.leaf)}) : tr('trafficTrunk'),
    };
  }
  const columns = (after ? [before, after] : [before]).map(reading);
  const current = columns[columns.length - 1];
  const rows = {route: 'trafficRoute', load: 'trafficLoad', trunk: 'trafficTrunk', receive: 'trafficReceive', limit: 'trafficLimit'} as const;
  return <>
    <label>{tr('trafficPattern')}
      <select id="trafficPattern" value={pattern} onChange={e => change({...choice, pattern: e.target.value as TrafficPattern})}>
        <option value="remote">{tr('trafficRemote')}</option>
        <option value="all">{tr('trafficAll')}</option>
      </select>
    </label>
    <label htmlFor="trafficDemand">{tr('trafficDemand')} · <b>{percent}%</b> · {format(gbps * percent / 100)} / {gbps} Gb/s</label>
    <input type="range" id="trafficDemand" min="0" max="100" step="1" value={percent}
      aria-valuetext={percent + '% · ' + format(gbps * percent / 100) + ' Gb/s'}
      onChange={e => change({...choice, percent: +e.target.value})} />
    <div id="trafficStatus" role="status" data-state={!current ? 'disconnected' : current.overloaded ? 'overloaded' : 'ok'}>
      {!current ? tr('trafficDisconnected') : current.overloaded
        ? tr('trafficOver', {name: current.reason, pct: current.safePercent}) : tr('trafficFits')}
    </div>
    {current && <div id="trafficPath">
      {!percent ? <p className="sub">{tr('trafficIdle')}</p>
        : !path ? <p className="sub">{tr('trafficUnplaced')}</p>
        : !linksEnabled ? <p className="sub">{tr('trafficHidden')}</p>
        : <>
          <label className="check"><input type="checkbox" id="trafficFollow" checked={follow}
            onChange={e => setFollow(e.target.checked)} /> {tr('trafficFollow')}</label>
          {follow && <div id="trafficTrace" data-over={path.trace?.overloaded}>
            <strong>{anchorText(path.trace?.reverse ? path.spine : path.leaf)} → {anchorText(path.trace?.reverse ? path.leaf : path.spine)}</strong>
            <div>{tr('trafficDirection', {n: path.count, load: current.trunk})}</div>
            <p className="sub">{tr(path.trace?.overloaded ? 'trafficRed' : path.degraded ? 'trafficAmber' : 'trafficPurple')}</p>
          </div>}
        </>}
    </div>}
    <table id="trafficResults">
      <thead><tr>
        <th scope="col">{tr('trafficCheck')}</th>
        <th scope="col">{tr('ibBase')}</th>
        {after && <th scope="col">{tr('ibAfter')}</th>}
      </tr></thead>
      <tbody>{(Object.keys(rows) as (keyof typeof rows)[]).map(k => <tr key={k} data-metric={k}>
        <th scope="row">{tr(rows[k])}</th>
        {columns.map((value, i) => <td key={i}>{value?.[k] ?? '—'}</td>)}
      </tr>)}</tbody>
    </table>
    {current?.overloaded && <button type="button" id="trafficReduce" onClick={() => change({...choice, percent: current.safePercent})}>
      {tr('trafficReduce', {pct: current.safePercent})}
    </button>}
    <p className="sub">{tr('trafficScope')}</p>
  </>;
}
