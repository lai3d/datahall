import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {aislePlan, turn, HALF_X, HALF_Z, type AislePlan, type Pose} from './aisle.ts';
import {CAT} from './catalog.ts';
import {equipmentName, GRID, keyOf} from './grid.ts';
import {catName, tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {inView, state} from './state.ts';
import type {Item} from './types.ts';
import type {Actions} from './ui.tsx';

type Aim = Actions['aimAisle'];
type Stop = AislePlan['stops'][number];
interface Visit {plan: AislePlan; start: Pose}

const kw = (n: number) => String(+n.toFixed(2));
const motion = new Set(['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown']);
function advance(plan: AislePlan, p: Pose, keys: Set<string>, dt: number){
  const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));
  const f = axis('w', 's'), r = axis('d', 'a');
  const step = 1.55 * dt / Math.max(1, Math.hypot(f, r));
  const yaw = axis('arrowright', 'arrowleft'), pitch = axis('arrowup', 'arrowdown');
  return plan.move(turn(p, yaw * 100 * dt, pitch * 80 * dt), f * step, r * step);
}

function MiniMap({plan, model, pose, target}: {plan: AislePlan; model: HallModel; pose: Pose; target?: Stop}){
  return <svg id="aisleMap" role="img" aria-label={tr('aisleMap')} viewBox={[-HALF_X, -HALF_Z, 2 * HALF_X, 2 * HALF_Z].join(' ')}>
    {plan.stops.map(s => <rect key={s.key} x={s.x - s.half + .035} y={s.z - GRID.CZ / 2 + .035}
      width={s.half * 2 - .07} height={GRID.CZ - .07} rx=".06"
      fill={model.alerts.has(s.key) || state.failed.has(s.key) ? '#ff867d' : '#85adbf'}
      opacity={inView(s.item) ? 1 : .26} strokeWidth=".1" stroke={s === target ? '#fff' : 'none'} />)}
    <g transform={'translate(' + pose.x + ' ' + pose.z + ') rotate(' + pose.yaw + ')'}>
      <path d="M0,0 L-1.3,-1.8 L1.3,-1.8 Z" fill="#6df3ef" opacity=".26"/>
      <path d="M0,-.42 L.28,.27 L0,.16 L-.28,.27 Z" fill="#67ffec" stroke="#08212b" strokeWidth=".07"/>
    </g>
  </svg>;
}

function Reading({model, target, go, plan}: {model: HallModel; target?: Stop; go(p: Pose): void; plan: AislePlan}){
  if (!target) return <p>{tr('aisleAim')}</p>;
  const {key, item, id} = target;
  const t = CAT[item.type], info = model.supplyByKey.get(key), supply = info?.supply;
  const source = (it: Item | null | undefined) => {
    if (!it) return <strong className="bad">{tr('drillLost')}</strong>;
    const pos = plan.stops.find(s => s.key === keyOf(it.x, it.z))?.pose;
    return pos ? <button type="button" className="link" onClick={() => go(pos)}>{equipmentName(it)}</button> : equipmentName(it);
  };
  return <>
    <div className="aisle-id">{id} · {tr('phaseN', {n: item.phase ?? 1})}</div>
    <strong>{catName(t)}</strong>
    {!inView(item) ? <p>{tr('aisleLater')}</p> : state.failed.has(key) ? <p className="bad">{tr('drillFailed')}</p> :
      <dl>
        {t.kw != null && <><dt>{tr('rowPower')}</dt><dd>{kw(t.kw)} kW</dd></>}
        {!!t.gpus && <><dt>{t.id === 'cm384' ? 'NPU' : 'GPU'}</dt><dd>{t.gpus}</dd></>}
        {!!t.airCool && <><dt>{tr('rowAirCap')}</dt><dd>{kw(t.airCool)} kW</dd></>}
        {!!t.ports && <><dt>{tr('rowPorts')}</dt><dd>{t.ports}</dd></>}
        {supply && <>
          <dt>{tr('rowLoad')}</dt>
          <dd className={supply.overloaded ? 'bad' : ''}>{kw(supply.loadKw)} / {kw(supply.capacityKw)} kW</dd>
          {supply.overloaded && <dd className="bad">{tr('drillOver', {kw: kw(supply.loadKw - supply.capacityKw)})}</dd>}
          <dt>{tr('rowConsumers')}</dt><dd>{supply.consumers.length}</dd>
        </>}
        {!!t.kw && !!t.liq && <><dt>{tr('rowCoolantFrom')}</dt><dd>{source(info?.links?.coolantSource)}</dd></>}
        {!!t.kw && <><dt>{tr('rowPowerFrom')}</dt><dd>{source(info?.links?.powerFeed)}</dd></>}
      </dl>}
  </>;
}

function AisleDialog({visit: {plan, start}, model, aim, close}: {visit: Visit; model: HallModel; aim: Aim; close(): void}){
  const dialog = useRef<HTMLDialogElement>(null), viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{id: number; x: number; y: number} | null>(null);
  const [pose, setPose] = useState(start);
  const [key, setKey] = useState<string | null>(null);
  const target = plan.stops.find(s => s.key === key);
  const held = useRef(new Set<string>());
  const frame = useRef(0);
  const stop = () => { held.current.clear(); cancelAnimationFrame(frame.current); };
  function go(p: Pose){
    stop();
    setPose(p);
    viewport.current?.focus();
  }
  // Restore native focus first. The queued close event can otherwise arrive
  // after the user has already pressed Enter to begin the next visit.
  const leave = () => {
    dialog.current?.close();
    close();
  };
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    viewport.current?.focus();
    window.addEventListener('hashchange', leave);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('blur', stop);
      window.removeEventListener('hashchange', leave);
      aim(null);
    };
  }, [aim]);
  useLayoutEffect(() => { setKey(aim(pose)); }, [aim, pose]);
  const tap = (k: string) => setPose(p => advance(plan, p, new Set([k]), .12));
  function hold(k: string){
    const keys = held.current;
    if (keys.has(k)) return;
    keys.add(k);
    tap(k);
    if (keys.size > 1) return;
    let last = performance.now() + 100;
    const tick = (now: number) => {
      if (!keys.size) return;
      if (now > last){
        const dt = Math.min(.08, (now - last) / 1000);
        last = now;
        const pressed = new Set(keys);
        setPose(p => advance(plan, p, pressed, dt));
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }
  return <dialog id="aisle" ref={dialog} onCancel={e => { e.preventDefault(); leave(); }} aria-labelledby="aisleTitle"
    onKeyDown={e => {
      e.stopPropagation();
      const k = e.key.toLowerCase();
      if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.altKey || e.metaKey || !motion.has(k)) return;
      e.preventDefault();
      if (!e.repeat) hold(k);
    }}
    onKeyUp={e => { held.current.delete(e.key.toLowerCase()); if (!held.current.size) stop(); }}>
    <div id="aisleView" ref={viewport} tabIndex={0} role="application" aria-label={tr('aisleOpen')} aria-describedby="aisleGuide"
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {id: e.pointerId, x: e.clientX, y: e.clientY};
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = d.x - e.clientX, dy = e.clientY - d.y;
        d.x = e.clientX; d.y = e.clientY;
        setPose(p => turn(p, dx * .22, dy * .2));
      }}
      onLostPointerCapture={() => { drag.current = null; }} />
    <div id="aisleReticle" aria-hidden="true" />
    <div className="aisle-head">
      <h2 id="aisleTitle">{tr('aisleTitle')}</h2>
      <select id="aisleJump" aria-label={tr('aisleJump')} value="" onChange={e => {
        const p = plan.stops.find(s => s.key === e.target.value)?.pose;
        if (p) go(p);
      }}>
        <option value="" disabled>{tr('aisleJump')}</option>
        {plan.stops.map(({key, id, item, pose}) => <option key={key} disabled={!pose} value={key}>
          {id} · {catName(CAT[item.type])}
          {!pose ? ' · ' + tr('aisleBlocked') : !inView(item) ? ' · ' + tr('phaseN', {n: item.phase ?? 1})
            : state.failed.has(key) ? ' · ' + tr('drillFailed') : model.alerts.has(key) ? ' · ' + tr('aisleAlert') : ''}
        </option>)}
      </select>
      <button id="aisleHome" type="button" onClick={() => go(start)}>{tr('camReset')}</button>
      <button id="aisleClose" type="button" onClick={leave}>{tr('aisleClose')} · Esc</button>
    </div>
    <div id="aisleReading" aria-live="polite">
      <Reading model={model} target={target} go={go} plan={plan} />
    </div>
    <MiniMap plan={plan} model={model} pose={pose} target={target} />
    <div className="aisle-tools">
      <div id="aisleGuide">{tr('aisleGuide')}</div>
      <div>
        {([['arrowleft','↶','inspectLeft'], ['w','↑','aisleForward'], ['arrowright','↷','inspectRight'],
          ['a','←','aisleLeft'], ['s','↓','aisleBack'], ['d','→','aisleRight']] as const).map(([k, glyph, label]) =>
          <button key={k} type="button" data-move={k} aria-label={tr(label)} title={tr(label)} onClick={() => tap(k)}>{glyph}</button>)}
      </div>
    </div>
  </dialog>;
}

export function AisleVisit({model, aim}: {model: HallModel; aim: Aim}){
  const [visit, setVisit] = useState<Visit | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => { setBlocked(false); }, [model]);
  if (!model.all.length) return null;
  function open(){
    const plan = aislePlan(model.all);
    const stops = plan.stops.filter(s => s.pose);
    const first = stops.find(s => s.key === state.selected) ?? stops.find(s => model.alerts.has(s.key))
      ?? stops.find(s => inView(s.item)) ?? stops[0];
    if (!first?.pose){ setBlocked(true); return; }
    setVisit({plan, start: plan.approach({z: first.z, pose: first.pose})});
  }
  return <div className="aisle-entry">
    <button id="aisleOpen" type="button" aria-haspopup="dialog" onClick={open}>{tr('aisleOpen')}</button>
    <p className="sub" role="status">{tr(blocked ? 'aisleFull' : 'aisleHint')}</p>
    {visit && createPortal(<AisleDialog visit={visit} model={model} aim={aim} close={() => setVisit(null)} />, document.body)}
  </div>;
}
