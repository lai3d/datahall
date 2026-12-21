import {useMemo, useState} from 'react';
import {FabricLinks, PlaneSelect, type LinkControls} from './fabric-links-panel.tsx';
import {CAT} from './catalog.ts';
import {rackFabric, type FabricPlane, type HallFabric} from './fabric.ts';
import {trafficBundle, traceLoad} from './fabric-links.ts';
import {trafficProfile} from './fabric-traffic.ts';
import {TrafficPanel, type TrafficChoice} from './fabric-traffic-panel.tsx';
import {connectivity, unavailableSwitches, type FabricFault} from './fabric-drill.ts';
import {equipmentName} from './grid.ts';
import {getLang, tr} from './i18n.ts';
import {state} from './state.ts';

const ROLES = {leaf: 'ibLeaf', spine: 'ibSpine', core: 'ibCore'} as const;
const TESTS = {...ROLES, access: 'ibAccess', trunk: 'ibTrunk'} as const;
const METRICS = {attached: 'ibAttached', largest: 'ibLargest', groups: 'ibGroups', links: 'ibLinks'} as const;
const label = (plane: FabricPlane, i: number) => tr(ROLES[plane.switches[i].role]) + ' ' + plane.switches[i].number;

function targets(plane: FabricPlane, index: number){
  const options: {fault: FabricFault; text: string}[] = [
    {fault: {kind: 'switch', index}, text: tr('ibWhole')},
  ];
  plane.access.forEach(({rack, leaf, count}, i) => {
    if (leaf === index) options.push({fault: {kind: 'access', index: i},
      text: tr('ibOneLink', {name: 'NIC · ' + equipmentName(rack), n: count})});
  });
  plane.trunks.forEach(({from, to, count}, i) => {
    if (from === index || to === index) options.push({fault: {kind: 'trunk', index: i},
      text: tr('ibOneLink', {name: label(plane, from === index ? to : from), n: count})});
  });
  return options;
}

const initial = {plane: 0, index: 0, target: 0, simulate: false, assume: false};

export function FabricDrillPanel({fabric, controls}: {fabric: HallFabric; controls: LinkControls}){
  const [choice, set] = useState(initial);
  const [open, setOpen] = useState(false);
  const [follow, setFollow] = useState(false);
  const [traffic, setTraffic] = useState<TrafficChoice>({pattern: 'remote', percent: 100});
  const visible = state.ui.mode === 'drill';
  const plane = visible ? fabric.planes[choice.plane] : undefined;
  // The editor remounts this exercise on wiring or IB rack availability
  // changes. Avoid a graph traversal for each unrelated editor notification.
  const baseline = useMemo(() => {
    if (!plane) return null;
    const unavailable = unavailableSwitches(plane, state.failed);
    const missing = plane.switches.filter(s => !s.rack).length;
    const offline = choice.assume ? new Set<number>() : unavailable;
    return {unavailable, missing, offline, base: connectivity(plane, offline)};
  }, [plane, choice.assume]);
  const lang = getLang();
  const options = useMemo(() => plane ? targets(plane, choice.index) : [], [plane, choice.index, lang]);
  const result = useMemo(() => plane && baseline && choice.simulate
    ? connectivity(plane, baseline.offline, options[choice.target].fault) : null, [plane, baseline, options, choice]);
  // The chart and the 3D trace consume the same profile. Moving the slider
  // rescales the reading without running the route search again.
  const before = useMemo(() => open && baseline ? trafficProfile(baseline.base, traffic.pattern) : null, [open, baseline, traffic.pattern]);
  const after = useMemo(() => open && result ? trafficProfile(result, traffic.pattern) : null, [open, result, traffic.pattern]);
  const current = after ?? before;
  const load = current && traceLoad(current, traffic.percent);
  const path = useMemo(() => plane && baseline && current
    ? trafficBundle(plane, baseline.unavailable, current, load) : undefined,
    [plane, baseline, current, load]);
  if (!visible) return null;
  const spectrum = fabric.network === 'spectrumx';
  const title = tr(spectrum ? 'sxDrillTitle' : 'ibTitle');
  if (!plane || !baseline) return <><h2>{title}</h2><p id="ibEmpty" className="sub">{tr('ibEmpty')}</p></>;

  const {unavailable, missing, offline, base} = baseline;
  const now = result ?? base;
  const gbps = rackFabric(CAT[plane.type], fabric.network)!.nicGbps;
  const {n1} = base;
  const {oversubscription, railOptimized} = state.fabric;
  return (
    <section id="ibDrill" aria-labelledby="ibTitle">
      <h2 id="ibTitle">{title}</h2>
      <p className="sub">{tr('repFabricOptions', {net: tr(state.fabric.network === 'spectrumx' ? 'fabricNetSpectrumx' : 'fabricNetX800'), r: oversubscription, rails: tr(railOptimized ? 'repRailsOn' : 'repRailsOff')})}</p>
      <PlaneSelect id="ibPlane" planes={fabric.planes} index={choice.plane} onChange={plane => set({...initial, plane})} />
      {unavailable.size > 0 && <div id="ibUnavailable">
        {tr(spectrum ? 'sxUnavailable' : 'ibUnavailable', {need: missing, n: unavailable.size - missing})}
        <label><input id="ibAssume" type="checkbox" checked={choice.assume}
          onChange={e => set({...initial, plane: choice.plane, assume: e.target.checked})} /> {tr('ibAssume')}</label>
      </div>}
      {!offline.size && <>
        <label>{tr('ibSwitch')}
          <select id="ibSwitch" value={choice.index} onChange={e => set({...choice, index: +e.target.value, target: 0, simulate: false})}>
            {plane.switches.map((s, i) => <option key={i} value={i}>{label(plane, i)} · {s.rack
              ? equipmentName(s.rack) + ' / ' + s.slot : tr('ibNoSlot')}</option>)}
          </select>
        </label>
        <label>{tr('ibFault')}
          <select id="ibFault" value={choice.target} onChange={e => set({...choice, target: +e.target.value, simulate: false})}>
            {options.map(({fault, text}, i) => <option key={i} data-kind={fault.kind} value={i}>{text}</option>)}
          </select>
        </label>
        <button id="ibToggle" type="button" onClick={() => set({...choice, simulate: !choice.simulate})}>
          {tr(choice.simulate ? 'ibRestore' : 'ibFail')}
        </button>
      </>}
      <FabricLinks key={choice.plane} controls={controls} plane={plane} unavailable={unavailable}
        trace={follow ? path : undefined} focus={offline.size ? undefined : choice.index} fault={choice.simulate ? options[choice.target].fault : undefined} />
      <div id="ibStatus" role="status" data-connected={now.connected}>
        <b>{tr(choice.assume ? 'ibPlanned' : 'ibInstalled')} · {tr(now.connected ? 'ibConnected' : 'ibSplit')}</b>
        <div>{tr('ibReach', {n: now.largest, total: now.endpoints})}</div>
        <div className="bar"><i style={{width: 100 * now.largest / now.endpoints + '%'}} /></div>
      </div>
      <table id="ibResults">
        <thead><tr><th scope="col">{tr('ibPlane')} {plane.number}</th>
          <th scope="col">{tr('ibBase')}</th>{choice.simulate && <th scope="col">{tr('ibAfter')}</th>}
        </tr></thead>
        <tbody>{(Object.keys(METRICS) as (keyof typeof METRICS)[]).map(k => <tr key={k} data-metric={k}>
          <th scope="row">{tr(METRICS[k])}</th><td>{base[k]}</td>
          {choice.simulate && <td data-changed={now[k] !== base[k]}>{now[k]}</td>}
        </tr>)}</tbody>
      </table>
      <details id="fabricTraffic" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{tr('trafficTitle')}</summary>
        {before && <TrafficPanel before={before} after={after} gbps={gbps} label={i => label(plane, i)}
          choice={traffic} change={setTraffic} path={path} follow={follow} linksEnabled={controls.enabled}
          setFollow={setFollow} />}
      </details>
      {n1 ? <table id="ibN1">
        <caption>{tr('ibN1')}</caption>
        <thead><tr><th scope="col">{tr('ibPart')}</th><th scope="col">{tr('ibCritical')}</th><th scope="col">N+1</th></tr></thead>
        <tbody>{(Object.keys(TESTS) as (keyof typeof TESTS)[]).map(k => n1.total[k] > 0 && <tr key={k} data-kind={k}>
          <th scope="row">{tr(TESTS[k])}</th><td>{n1.critical[k]} / {n1.total[k]}</td>
          <td data-pass={!n1.critical[k]}>{tr(n1.critical[k] ? 'ibNo' : 'ibYes')}</td>
        </tr>)}</tbody>
      </table> : <p className="sub">{tr('ibBlocked')}</p>}
      <p className="sub">{tr('ibScope')}</p>
    </section>
  );
}
