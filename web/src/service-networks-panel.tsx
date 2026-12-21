import {useState} from 'react';
import {CAT} from './catalog.ts';
import {tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {SERVICE_EXAMPLES, serviceNetwork, serviceRacks, type Service, type ServiceInputs} from './service-networks.ts';
import {state} from './state.ts';

type Inputs = Partial<Record<keyof ServiceInputs, string>>;
const rate = (value: number) => value + ' Gb/s';

function NetworkCase({service, racks}: {service: Service; racks: ReturnType<typeof serviceRacks>}){
  const [draft, set] = useState<Inputs>({});
  const [editing, setEditing] = useState(false);
  if (!racks.compute) return null;
  const storage = service === 'storage';
  const name = tr(storage ? 'serviceStorage' : 'serviceFront');
  const title = 'service-' + service;
  const fields = {
    demand: 'serviceDemand', accessLinks: 'serviceAccessLinks', accessRate: 'serviceAccessRate',
    serviceLinks: storage ? 'serviceStorageLinks' : 'serviceGatewayLinks',
    serviceRate: storage ? 'serviceStorageRate' : 'serviceGatewayRate',
  } as const;
  const inputs = {...SERVICE_EXAMPLES[service]};
  for (const key of Object.keys(fields) as (keyof ServiceInputs)[]){
    const raw = draft[key];
    if (raw !== undefined) inputs[key] = raw === '' ? NaN : Number(raw);
  }
  const result = serviceNetwork(racks, service, inputs);
  const missing = storage && !racks.storage;
  const serviceTarget = result?.minService;
  const status = !result ? 'invalid' : missing ? 'missing' : result.normal.gap ? 'short' : result.resilient ? 'pass' : 'risk';
  const tests = {
    normal: 'serviceNormal', loseAccess: 'serviceLoseAccess',
    loseService: storage ? 'serviceLoseStorage' : 'serviceLoseGateway',
  } as const;

  return <section className="service-case" data-service={service} aria-labelledby={title}>
    <h3 id={title}>{name}</h3>
    {result && <p>{tr('serviceAccess', {n: inputs.accessLinks, gbps: inputs.accessRate})} → {tr(storage ? 'serviceStoreSide' : 'serviceGateSide',
      {racks: storage ? racks.storage : 1, n: inputs.serviceLinks, gbps: inputs.serviceRate})}</p>}
    <details className="service-fields" open={editing} onToggle={event => setEditing(event.currentTarget.open)}>
      <summary>{tr('serviceEdit')}</summary>
      {(Object.keys(fields) as (keyof ServiceInputs)[]).map(key =>
        <label key={key}>{tr(fields[key])}
          <input id={title + '-' + key} type="number" inputMode="numeric" required
            min={key === 'accessLinks' || key === 'serviceLinks' ? 0 : 1} step={1}
            value={draft[key] ?? String(inputs[key])}
            onChange={e => set({...draft, [key]: e.target.value})} />
        </label>)}
      <button type="button" onClick={() => set({})}>{tr('serviceReset')}</button>
    </details>
    {!result ? <p role="alert">{tr('serviceInvalid')}</p> : <>
      <div role="status" data-state={status}>
        <b>{tr('serviceTotal', {n: inputs.demand, racks: racks.compute, total: result.requested})}</b>
        <div>{missing ? tr('serviceMissing') : result.normal.gap ? tr('serviceShort', {gap: result.normal.gap})
          : tr(result.resilient ? 'servicePass' : 'serviceRisk')}</div>
      </div>
      {!missing && <>
        <p className="sub">{tr('serviceCapacity', {n: result.access, total: result.capacity})}</p>
        <table aria-labelledby={title}>
          <thead><tr><th scope="col">{tr('serviceCase')}</th>
            <th scope="col">{tr('serviceCarried')}</th><th scope="col">{tr('serviceGap')}</th></tr></thead>
          <tbody>{(Object.keys(tests) as (keyof typeof tests)[]).map(key => {
            const reading = result[key];
            return <tr key={key} data-case={key}>
              <th scope="row">{tr(tests[key])}</th>
              {reading ? <><td>{rate(reading.carried)}</td><td data-short={reading.gap > 0}>{rate(reading.gap)}</td></>
                : <td colSpan={2}>{tr('serviceNone')}</td>}
            </tr>;
          })}</tbody>
        </table>
        {!result.resilient && serviceTarget != null && <div className="service-plan">
          <p>{tr(storage ? 'serviceSizeStorage' : 'serviceSizeGateway', {n: result.minAccess, total: serviceTarget})}</p>
          <button type="button" onClick={() => set({...draft,
            accessLinks: String(Math.max(inputs.accessLinks, result.minAccess)),
            serviceLinks: String(Math.max(inputs.serviceLinks, serviceTarget)),
          })}>{tr('serviceTry')}</button>
        </div>}
      </>}
    </>}
  </section>;
}

export function ServiceNetworks({model}: {model: HallModel}){
  const racks = state.ui.mode === 'drill' ? serviceRacks(model.active, CAT) : {compute: 0, storage: 0};
  return <details id="serviceNetworks">
    <summary>{tr('serviceTitle')}</summary>
    <p className="sub">{racks.compute ? tr('serviceIntro', {racks: racks.compute, n: racks.storage}) : tr('serviceEmpty')}</p>
    <NetworkCase service="front" racks={racks} />
    <NetworkCase service="storage" racks={racks} />
    {racks.compute > 0 && <p className="sub">{tr('serviceScope')}</p>}
  </details>;
}
