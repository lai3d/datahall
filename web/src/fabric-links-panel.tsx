import {useLayoutEffect, useMemo, useState} from 'react';
import {CAT} from './catalog.ts';
import type {FabricPlane} from './fabric.ts';
import {unavailableSwitches, type FabricFault} from './fabric-drill.ts';
import {fabricBundles, type FabricBundle} from './fabric-links.ts';
import {equipmentName} from './grid.ts';
import {catName, tr} from './i18n.ts';
import {state} from './state.ts';

export interface LinkControls {
  enabled: boolean;
  onToggle(enabled: boolean): void;
  draw(bundles: FabricBundle[]): void;
}

export function PlaneSelect({planes, index, onChange, id}: {
  planes: FabricPlane[]; index: number; onChange(i: number): void; id: string;
}){
  return <label>{tr('ibPlane')}
    <select id={id} value={index} onChange={e => onChange(+e.target.value)}>
      {planes.map((p, i) => <option key={i} value={i}>{catName(CAT[p.type])} · {tr('ibPlane')} {p.number}</option>)}
    </select>
  </label>;
}

export function DesignLinks({planes, controls}: {planes: FabricPlane[]; controls: LinkControls}){
  const [index, setIndex] = useState(0);
  const plane = planes[index];
  // The editor remounts this control when wiring or rack availability changes.
  const unavailable = useMemo(() => unavailableSwitches(plane, state.failed), [plane]);
  return <>
    {planes.length > 1 && <PlaneSelect planes={planes} index={index} onChange={setIndex} id="fabric3dPlane" />}
    <FabricLinks key={index} plane={plane} unavailable={unavailable} controls={controls} />
  </>;
}

export function FabricLinks({plane, unavailable, focus, fault, controls, trace}: {
  trace?: FabricBundle;
  plane: FabricPlane; unavailable: ReadonlySet<number>; focus?: number; fault?: FabricFault; controls: LinkControls;
}){
  const {enabled, onToggle, draw} = controls;
  // Limit dense views to a single switch's fan-out. Drill has its own switch selector.
  const leaves = useMemo(() => {
    if (focus !== undefined || plane.trunks.length <= 64) return [];
    return [...new Set(plane.trunks.filter(t => plane.switches[t.from].role === 'leaf'
      && !unavailable.has(t.from) && !unavailable.has(t.to)).map(t => t.from))];
  }, [plane, unavailable, focus]);
  const [leaf, setLeaf] = useState<number>();
  const selected = focus ?? (leaf !== undefined && leaves.includes(leaf) ? leaf : leaves[0]);
  const bundles = useMemo(() => !enabled ? [] : trace ? [trace] : fabricBundles(plane, unavailable, selected, fault),
    [enabled, trace, plane, unavailable, selected, fault]);
  useLayoutEffect(() => {
    draw(bundles);
    return () => draw([]);
  }, [draw, bundles, state.ui.dark, state.powered]);

  if (!plane.trunks.length) return <p className="sub">{tr('ibSingleTier')}</p>;
  return <div className="fabricLinks">
    <label className="check"><input type="checkbox" id="fabric3d" checked={enabled}
      onChange={e => onToggle(e.target.checked)} /> {tr('ibShowLinks')}</label>
    {enabled && <>
      {leaves.length > 0 && <label>{tr('ibDense')}
        <select id="fabric3dLeaf" value={selected} onChange={e => setLeaf(+e.target.value)}>
          {leaves.map(i => {
            const s = plane.switches[i];
            return <option key={i} value={i}>{tr('ibLeaf')} {s.number} · {equipmentName(s.rack!)} / {s.slot}</option>;
          })}
        </select>
      </label>}
      <div id="fabric3dCount" role="status">{tr('ibBundles', {n: bundles.length, total: bundles.reduce((n, b) => n + b.count, 0)})}</div>
      {trace ? <p className="sub">{tr('trafficFollowing')}</p> : <p className="sub">{tr(selected === undefined ? 'ibRoutes' : 'ibFocusedRoutes')}
        {bundles.some(b => b.degraded) && ' ' + tr('ibDegraded')}</p>}
    </>}
  </div>;
}
