import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {catName, tr} from './i18n.ts';
import {rackUnits} from './rack-layout.ts';
import type {CatalogItem, Part} from './types.ts';
import type {createRackView} from './rack-view.ts';

const PART_NAMES = {
  compute: 'inspectCompute', nvswitch: 'inspectNvlink', scaleup: 'inspectScaleUp', power: 'inspectPower',
  system: 'inspectSystem', npunode: 'inspectNode', ibswitch: 'inspectIb', ethswitch: 'inspectEther', tor: 'inspectTor',
} as const;
const NOTES = {
  compute: 'inspectChips', nvswitch: 'inspectInternal', scaleup: 'inspectInternal', power: 'inspectRating',
  system: 'inspectChips', npunode: 'inspectChips', ibswitch: 'inspectPorts', ethswitch: 'inspectPorts', tor: 'inspectMgmt',
} as const;

interface Props {rack: CatalogItem; describe(p: Part): string}

function RackDialog({rack, describe, close}: Props & {close(): void}){
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<ReturnType<typeof createRackView> | null>(null);
  const drag = useRef<{id: number; x: number; y: number; moved: boolean} | null>(null);
  const units = useMemo(() => rackUnits(rack), [rack]);
  const [active, select] = useState(() => units.findIndex(u => u.part === rack.parts![0]));
  const [pull, setPull] = useState(95);
  const [isolated, isolate] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const {part, number} = units[active];
  useLayoutEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);
  useEffect(() => {
    let cancelled = false;
    const element = canvas.current!;
    const unavailable = () => { if (!cancelled) setStatus('unavailable'); };
    element.addEventListener('webglcontextlost', unavailable);
    import('./rack-view.ts').then(({createRackView}) => {
      if (cancelled) return;
      view.current = createRackView(element, rack, units, select);
      setStatus('ready');
    }).catch(unavailable);
    return () => {
      cancelled = true;
      element.removeEventListener('webglcontextlost', unavailable);
      view.current?.dispose();
      view.current = null;
    };
  }, [rack, units]);
  useLayoutEffect(() => {
    if (status === 'ready') view.current?.update({active, pull, isolated});
  }, [active, pull, isolated, status]);

  // Release the view before the next activation, even when Esc and Enter
  // arrive before the browser dispatches its queued close event.
  const leave = () => {
    dialog.current?.close();
    close();
  };
  const choose = (p: Part, n = 1) => select(units.findIndex(u => u.part === p && u.number === n));
  const ready = status === 'ready';
  const perUnit = part.gpus ?? part.ports ?? part.psus;
  const measure = part.gpus ? part.kind === 'npunode' ? 'NPU' : 'GPU' : part.ports ? tr('inspectLogicalPorts') : 'PSU';
  const name = tr(PART_NAMES[part.kind]);
  return <dialog id="rackInspector" ref={dialog} aria-labelledby="inspectTitle" onCancel={e => { e.preventDefault(); leave(); }}
    onKeyDown={e => e.stopPropagation()} onClick={e => { if (e.target === dialog.current) leave(); }}>
    <div className="method-head">
      <h2 id="inspectTitle">{tr('hParts')} · {catName(rack)}</h2>
      <button id="inspectClose" type="button" onClick={leave}>{tr('methodClose')}</button>
    </div>
    <div className="inspector-body">
      <div className="inspector-stage">
        <canvas ref={canvas} data-state={status} tabIndex={ready ? 0 : -1} aria-label={name + ' ' + number} aria-describedby="inspectHint"
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {id: e.pointerId, x: e.clientX, y: e.clientY, moved: false};
          }}
          onPointerMove={e => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            view.current?.orbit(-dx * .45, dy * .35);
            drag.current = {id: d.id, x: e.clientX, y: e.clientY, moved: true};
          }}
          onPointerUp={e => {
            const d = drag.current;
            if (d?.id !== e.pointerId) return;
            if (!d.moved) view.current?.hit(e.clientX, e.clientY);
            drag.current = null;
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={e => {
            if (!e.key.startsWith('Arrow')) return;
            e.preventDefault();
            view.current?.orbit(e.key === 'ArrowLeft' ? -15 : e.key === 'ArrowRight' ? 15 : 0,
              e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0);
          }} />
        {!ready && <p role="status">{tr(status === 'loading' ? 'inspectLoading' : 'inspectUnavailable')}</p>}
        <div className="inspector-tools">
          <button type="button" disabled={!ready} onClick={() => view.current?.orbit(-30, 0)} aria-label={tr('inspectLeft')}>↶</button>
          <button type="button" disabled={!ready} onClick={() => view.current?.reset()}>{tr('camReset')}</button>
          <button type="button" disabled={!ready} onClick={() => view.current?.orbit(30, 0)} aria-label={tr('inspectRight')}>↷</button>
        </div>
      </div>
      <div className="inspector-info">
        <div id="inspectKinds" role="group" aria-label={tr('inspectKind')}>
          {rack.parts!.map(p => <button type="button" key={p.kind} data-kind={p.kind} aria-pressed={part === p}
            onClick={() => choose(p)}>{tr(PART_NAMES[p.kind])}<b>× {p.n}</b></button>)}
        </div>
        <div className="inspector-step">
          <button type="button" aria-label={tr('inspectPrev')} disabled={number <= 1} onClick={() => choose(part, number - 1)}>‹</button>
          <strong id="inspectUnit" aria-live="polite">{name} · {number} / {part.n}</strong>
          <button type="button" aria-label={tr('inspectNext')} disabled={number >= part.n} onClick={() => choose(part, number + 1)}>›</button>
        </div>
        <div id="inspectCount" aria-live="polite">
          {perUnit && <strong>{part.n} × {perUnit} = {part.n * perUnit} {measure}</strong>}
          <p>{describe(part)}</p>
          <p>{tr(NOTES[part.kind])}</p>
        </div>
        <label>{tr('inspectPull')} <input id="inspectPull" type="range" min="0" max="100" step="1"
          disabled={!ready || isolated} value={pull} onChange={e => setPull(e.target.valueAsNumber)} /></label>
        <button type="button" id="inspectIsolate" disabled={!ready} onClick={() => isolate(!isolated)}>
          {tr(isolated ? 'inspectAll' : 'inspectIsolate')}
        </button>
        <p id="inspectHint" className="sub">{tr('inspectHint')}</p>
        <p className="sub">{tr('inspectNote')}</p>
      </div>
    </div>
  </dialog>;
}

export function RackInspector(props: Props){
  const [open, setOpen] = useState(false);
  if (!props.rack.parts?.length) return null;
  return <>
    <button type="button" id="inspectRack" aria-haspopup="dialog" onClick={() => setOpen(true)}>{tr('inspectOpen')}</button>
    {open && createPortal(<RackDialog {...props} close={() => setOpen(false)} />, document.body)}
  </>;
}
