// The built-in file is an aggregate of SenseTime HeliosData (CC BY 4.0).
// See docs/workload-trace.md for the pinned source, method and attribution.
import {useRef, useState} from 'react';
import sample from './helios-uranus.csv?raw';
import {tr} from './i18n.ts';
import {daySummary, MAX_TRACE_BYTES, parseJobDay} from './workload-trace.ts';
import type {JobDay, TraceError} from './workload-trace.ts';
import type {Item} from './types.ts';

const example = parseJobDay(sample);
const source = 'https://github.com/S-Lab-System-Group/HeliosData/tree/159f0caeec16600b9b6017862952a36aae01c43f';
const sampleHref = 'data:text/csv;charset=utf-8,' + encodeURIComponent(sample);

interface Props {items: Item[]; type: string; onUse: (jobs: number, perJob: number) => void}

interface ProfileProps extends Props {day: JobDay; selectedHour: number | null; onHour: (hour: number) => void}

function Profile({day, items, type, onUse, selectedHour, onHour}: ProfileProps){
  const summary = daySummary(day, items, type);
  if (!summary) return <p>{tr('traceGpuOnly')}</p>;
  const {start, peak} = summary;
  const hour = selectedHour ?? peak.hour;
  const selected = day.hours[hour];
  const height = (n: number) => 56 * n / Math.max(peak.max, 1);
  return (
    <>
      <p>{tr('traceDemand', {per: day.perJob, lo: summary.local, hi: summary.pooled})}</p>
      <table id="traceSummary">
        <thead><tr><th scope="col">{tr('traceReading')}</th><th scope="col">{tr('traceStart')}</th><th scope="col">{tr('tracePeak')}</th></tr></thead>
        <tbody>
          <tr><th scope="row">{tr('traceMax')}</th><td>{start.max}</td><td>{peak.max}</td></tr>
          <tr><th scope="row">{tr('traceLocal')}</th><td>{start.local}</td><td>{peak.local}</td></tr>
          <tr><th scope="row">{tr('tracePooled')}</th><td>{start.pooled}</td><td>{peak.pooled}</td></tr>
        </tbody>
      </table>
      <p className="sub">{tr('traceExplain')}</p>
      <div id="tracePlot">
        <svg viewBox="0 0 288 64" aria-hidden="true">
          {day.hours.map(({time, start, peak}, index) => <g key={time} transform={'translate(' + (index * 12) + ' 0)'}>
            <rect x="1" width="10" y={60 - height(peak)} height={height(peak)} fill="var(--copper)" />
            <rect x="1" width="10" y={60 - height(start)} height={height(start)} fill="var(--coolant)" />
            {index === hour && <rect x="0.5" y="1" width="11" height="62" stroke="var(--ink)" fill="none" />}
          </g>)}
        </svg>
        <input id="traceHour" type="range" min={0} max={23} step={1} value={hour} aria-label={tr('traceHour')}
          aria-valuetext={selected.time} onChange={e => onHour(Number(e.target.value))} />
        <div><span>00:00</span><strong>{selected.time}</strong><span>23:00</span></div>
      </div>
      <div className="goal" aria-live="polite">
        <button type="button" id="traceUseStart" disabled={!selected.start}
          onClick={() => onUse(selected.start, day.perJob)}>{tr('traceUseStart', {n: selected.start})}</button>
        <button type="button" id="traceUsePeak" disabled={!selected.peak}
          onClick={() => onUse(selected.peak, day.perJob)}>{tr('traceUsePeak', {n: selected.peak})}</button>
      </div>
    </>
  );
}

export function WorkloadTracePanel({type, items, onUse}: Props){
  const details = useRef<HTMLDetailsElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState<JobDay | TraceError>(example);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState<number | null>(null);
  async function read(f: File){
    setHour(null);
    if (f.size > MAX_TRACE_BYTES){ setInput({error: 'size', line: 0}); return; }
    setLoading(true);
    try { setInput(parseJobDay(await f.text())); }
    catch { setInput({error: 'format', line: 1}); }
    finally { setLoading(false); }
  }
  function selectDemand(jobs: number, perJob: number){
    onUse(jobs, perJob);
    details.current!.open = false;
    details.current!.querySelector('summary')?.focus();
  }
  return (
    <details id="workTrace" ref={details} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{tr('traceTitle')}</summary>
      {open && <>
        <p className="sub">{tr('traceIntro')}</p>
        <div className="row">
          <button type="button" id="traceImport" disabled={loading} onClick={() => file.current?.click()}>{tr('traceImport')}</button>
          <input hidden ref={file} id="traceFile" type="file" accept=".csv,text/csv" onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }} />
          {input !== example && <button type="button" disabled={loading} id="traceReset" onClick={() => { setHour(null); setInput(example); }}>{tr('traceReset')}</button>}
          <a href={sampleHref} download="helios-uranus.csv">{tr('traceDownload')}</a>
        </div>
        {loading ? <p role="status">{tr('traceLoading')}</p> : 'error' in input
          ? <p role="alert">{input.error === 'row' ? tr('traceRow', {line: input.line}) : tr(input.error === 'size' ? 'traceSize' : 'traceFormat')}</p>
          : <>
            {input === example ? <p className="sub" id="traceSource">
              {tr('traceSource')} <a href={source} target="_blank" rel="noopener noreferrer">SenseTime HeliosData</a>
              {' · '}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
            </p> : <p id="traceSource">{tr('traceCustom')}</p>}
            <Profile day={input} items={items} type={type} selectedHour={hour} onHour={setHour} onUse={selectDemand} />
          </>}
      </>}
    </details>
  );
}
