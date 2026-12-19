// Lab export (lab-export.ts): one plane of the Spectrum-X plan as an NVIDIA DSX Air topology with NVUE command files,
// and the same lab as an in-browser practice dialog (lab-sim-panel.tsx).
// The options are a draft in the component, like the goal form; nothing here changes the hall or the other exports
import {useMemo, useState} from 'react';
import type {HallFabric} from './fabric.ts';
import {PlaneSelect} from './fabric-links-panel.tsx';
import {tr} from './i18n.ts';
import {airText, buildLab, DEFAULT_LAB, MAX_HOSTS_PER_RACK, TRIAL} from './lab-export.ts';
import {LabSim} from './lab-sim-panel.tsx';

export function LabPanel({fabric, onSave}: {fabric: HallFabric; onSave(text: string): Promise<boolean>}){
  const [index, setIndex] = useState(0);
  const [hosts, setHosts] = useState(DEFAULT_LAB.hostsPerRack);
  const [image, setImage] = useState(DEFAULT_LAB.image);
  const [preconfigure, setPreconfigure] = useState(DEFAULT_LAB.preconfigure);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [practice, setPractice] = useState(false);
  const plane = fabric.planes[Math.min(index, fabric.planes.length - 1)];
  const rails = fabric.modeled.find(m => m.type === plane?.type)?.rails ?? 1;
  const lab = useMemo(() => plane ? buildLab(plane, rails, {...DEFAULT_LAB, hostsPerRack: hosts, image, preconfigure}) : 'empty',
    [plane, rails, hosts, image, preconfigure]);
  if (fabric.network !== 'spectrumx') return <p className="sub" id="labHint">{tr('labOnlyEthernet')}</p>;
  if (!plane) return null;
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setStatus('idle'); };
  const ok = typeof lab === 'object';
  const switches = ok ? lab.nodes.filter(n => n.role !== 'host').length : 0;
  return (
    <section id="lab" aria-labelledby="labTitle" data-switches={switches} data-hosts={ok ? lab.nodes.length - switches : 0} data-links={ok ? lab.links.length : 0}>
      <h3 id="labTitle">{tr('hLab')}</h3>
      <p className="sub">{tr('labIntro')}</p>
      {fabric.planes.length > 1 && <PlaneSelect planes={fabric.planes} index={index} onChange={change(setIndex)} id="labPlane" />}
      <label>{tr('labHosts')}
        <select id="labHosts" value={hosts} onChange={e => change(setHosts)(+e.target.value)}>
          {Array.from({length: MAX_HOSTS_PER_RACK}, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <label>{tr('labImage')}
        <input id="labImage" type="text" value={image} maxLength={64} spellCheck={false} onChange={e => change(setImage)(e.target.value)} />
      </label>
      <label className="check">
        <input id="labPreconfigure" type="checkbox" checked={preconfigure} onChange={e => change(setPreconfigure)(e.target.checked)} />
        <span>{tr('labPreconfigure')}</span>
      </label>
      <p className="sub">{tr('labPreconfigureHint')}</p>
      {ok
        ? <>
          <p className="sub" id="labSummary">{tr('labSummary', {switches, hosts: lab.nodes.length - switches, links: lab.links.length, cpu: lab.cpu, gib: Math.ceil(lab.memoryGiB)})}</p>
          {(lab.cpu > TRIAL.cpu || lab.memoryGiB > TRIAL.memoryGiB) && <p className="sub fabric-warn" id="labOverTrial">{tr('labOverTrial', {cpu: TRIAL.cpu, gib: TRIAL.memoryGiB})}</p>}
          <div className="row">
            <button type="button" id="labExport" disabled={status === 'saving'} onClick={() => {
              setStatus('saving');
              void onSave(airText(lab)).then(done => setStatus(done ? 'saved' : 'failed'));
            }}>{tr('labExport')}</button>
            <button type="button" id="simOpen" onClick={() => setPractice(true)}>{tr('simOpen')}</button>
          </div>
          <p className="sub">{tr('simOpenHint')}</p>
          {practice && <LabSim lab={lab} onClose={() => setPractice(false)} />}
          <p className="sub" id="labStatus" role="status">{status === 'saved' ? tr('labExported') : status === 'failed' ? tr('exportFailed') : ''}</p>
        </>
        : <p className="sub fabric-warn" id="labUnavailable">{tr('labTiers')}</p>}
      <p className="sub">{tr('labAccount')}</p>
    </section>
  );
}
