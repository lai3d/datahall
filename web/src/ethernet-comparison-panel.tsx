import {useState} from 'react';
import {CAT, CATALOG} from './catalog.ts';
import {ethernetComparison} from './ethernet-comparison.ts';
import {catName, tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {state} from './state.ts';

type Group = ReturnType<typeof ethernetComparison>['groups'][number];
type Counts = NonNullable<Group['choices'][number]['totals']>;
const count = new Intl.NumberFormat('en-US');
const sampleRacks = CATALOG.filter(d => d.gpus).map(d => ({type: d.id}));

function SwitchTable({group}: {group: Group}){
  const {device, choices, racks, nics, nicGbps, rails, planes, sources} = group;
  const rows: [keyof Counts, string][] = [
    ['tiers', tr('rowFabricTiers')], ['leaves', tr('etherLeaves')], ['spines', tr('etherSpines')],
    ['cores', tr('etherCores')], ['switches', tr('rowFabricSwitches')], ['rackUnits', tr('etherSpace')],
    ['endpoints', tr('etherAccess')], ['uplinks', tr('etherUplinks')], ['coreLinks', tr('etherCoreLinks')],
    ['ports', tr('etherUsed')], ['spare', tr('etherFree')],
  ];
  return <>
    <p>{tr('etherLoad', {racks, n: nics, gbps: nicGbps, planes, rails, r: state.fabric.oversubscription})}</p>
    <p className="sub">{tr(device.id === 'mi355' ? 'etherPollara' : device.id === 'helios' ? 'etherVulcano' : 'etherNvidia')}</p>
    <table id="ethernetCounts">
      <caption>{tr('etherTotals')}</caption>
      <thead><tr><th scope="col">{tr('etherModel')}</th>
        {choices.map(({card}) => <th key={card.id} scope="col" title={card.name}>{card.publisher}<br />{card.name.split('-').at(-1)}</th>)}
      </tr></thead>
      <tbody>
        <tr data-metric="radix"><th scope="row">{tr('etherRadix')}</th>{choices.map(({card, radix}) => <td key={card.id}>{radix}</td>)}</tr>
        <tr data-metric="height"><th scope="row">{tr('etherHeight')}</th>{choices.map(({card}) => <td key={card.id}>{card.rackUnits}U</td>)}</tr>
        {rows.map(([key, label]) => <tr key={key} data-metric={key}><th scope="row">{label}</th>
          {choices.map(({card, totals}) => <td key={card.id}>{totals ? count.format(totals[key]) : '—'}</td>)}
        </tr>)}
      </tbody>
    </table>
    {choices.some(c => !c.totals) && <p className="sub">{tr('etherTooLarge')}</p>}
    <p className="sub">{tr('etherLimits')}</p>
    <details className="sources">
      <summary>{tr('etherSources')}</summary>
      {[...choices.map(c => c.card), ...sources].map(source =>
        <p key={'id' in source ? source.id : source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.publisher} {'name' in source ? source.name : source.title}</a>
          {' · '}{tr('srcChecked', {date: source.checked})}
        </p>)}
    </details>
  </>;
}

export function EthernetComparisonPanel({model}: {model: HallModel}){
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const visible = open && state.ui.mode === 'design';
  const {groups, skipped} = visible ? ethernetComparison(model.planned, CAT, state.fabric) : {groups: [], skipped: []};
  const samples = visible ? ethernetComparison(sampleRacks, CAT, state.fabric).groups : [];
  const sample = samples.find(g => 'sample-' + g.device.id === selected);
  const group = sample ?? groups.find(g => g.device.id === selected) ?? groups[0];
  return <details id="ethernetComparison" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{tr('etherTitle')}</summary>
    {visible && <>
      <p className="sub">{tr('etherIntro')}</p>
      {!!skipped.length && <p className="sub">{tr('etherSkipped', {names: skipped.map(catName).join(tr('listSep'))})}</p>}
      <div className="goal"><label className="wide">{tr('etherType')}
        <select id="ethernetRack" value={sample ? selected : group?.device.id ?? ''} onChange={e => setSelected(e.target.value)}>
          {!groups.length && <option disabled value="">{tr('etherChoose')}</option>}
          {!!groups.length && <optgroup label={tr('etherPhase')}>
            {groups.map(({device, racks}) => <option key={device.id} value={device.id}>{catName(device)} × {racks}</option>)}
          </optgroup>}
          <optgroup label={tr('etherExamples')}>
            {samples.map(({device}) => <option key={device.id} value={'sample-' + device.id}>{tr('etherExample')} · {catName(device)}</option>)}
          </optgroup>
        </select>
      </label></div>
      {group && <SwitchTable group={group} />}
    </>}
  </details>;
}
