import {tr} from './i18n.ts';
import {FIRST_PING, NEIGHBORS, type FirstNetwork} from './lab-first-checks.ts';
import {routeCommand} from './lab-review.ts';
import {nextUplink, uplinkPhase, type UplinkDrill} from './lab-uplinks.ts';

const hints = {
  blocked: 'simFirstBlocked', baseline: 'simUplinkBaseline', degraded: 'simUplinkDegraded',
  outage: 'simUplinkOutage', reachable: 'simUplinkReachable', done: 'simUplinkDone',
} as const;
const labels = ['simUplinkInitial', 'simUplinkOneDown', 'simUplinkBothDown', 'simUplinkOneBack', 'simUplinkBothBack'] as const;

export function UplinkChecks({network, drill, toggle, inspect, exit}: {
  network: FirstNetwork; drill: UplinkDrill; toggle(link: number): void; inspect(command: string): void; exit(): void;
}){
  const {rows} = drill, phase = uplinkPhase(drill), action = nextUplink(drill, network);
  const prefix = network.dst + '/32';
  return <section id="simUplinks" data-phase={phase} aria-labelledby="simUplinkTitle">
    <div role="status">
      <strong id="simUplinkTitle">{tr('simUplinkTitle')}</strong>
      <p>{tr(hints[phase])}</p>
    </div>
    {rows.length > 0 && <table>
      <caption>leaf01 → leaf02 · {prefix}</caption>
      <thead><tr>
        <th scope="col">{tr('simUplinkStage')}</th>
        <th scope="col">BGP {network.primaryPort}</th>
        <th scope="col">BGP {network.backupPort}</th>
        <th scope="col">{tr('simUplinkVia')}</th>
        <th scope="col">ping</th>
      </tr></thead>
      <tbody>{rows.map((r, i) => <tr key={labels[i]}>
        <th scope="row">{tr(labels[i])}</th>
        <td>{r.primaryUp ? 'established' : 'idle'}</td>
        <td>{r.backupUp ? 'established' : 'idle'}</td>
        <td>{r.peers.join(', ') || tr('simUplinkNoRoute')}</td>
        <td data-ok={r.replied}>{tr(r.replied ? 'simPingOk' : 'simPingFail')}</td>
      </tr>)}</tbody>
    </table>}
    <div className="row">
      <span className="sub">{tr('simUplinkInspect')}</span>
      <button type="button" id="simUplinkBgp" className="link" onClick={() => inspect(NEIGHBORS)}>{tr('simUplinkBgp')}</button>
      <button type="button" id="simUplinkRoute" className="link" onClick={() => inspect(routeCommand(prefix))}>{tr('simUplinkRoute')}</button>
      <button type="button" id="simUplinkPing" className="link" onClick={() => inspect(FIRST_PING)}>{FIRST_PING}</button>
    </div>
    <div className="row">
      {action && <button type="button" id="simUplinkLink" onClick={() => toggle(action.link)}>
        {tr(action.reconnect ? 'simUplinkReconnect' : 'simUplinkDisconnect', action)}
      </button>}
      <button type="button" id="simUplinkExit" className="link" onClick={exit}>
        {tr(network.cut || network.backupCut ? 'simUplinkLeave' : 'simFirstFinish')}
      </button>
    </div>
  </section>;
}
