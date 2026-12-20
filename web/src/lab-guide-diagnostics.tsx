import {tr} from './i18n.ts';
import {FIRST_PING, NEIGHBORS, type EcmpPaths, type FirstNetwork, type SpineTrace} from './lab-first-checks.ts';
import {bgpPrefixProbe, linkProbe, loopbackProbe, neighborProbe, originProbes, routeCommand} from './lab-review.ts';

interface Props {
  network: FirstNetwork;
  inspect(node: string, command: string): void;
}

export function GuideProbes({network, inspect}: Props){
  return <div className="row">
    <span className="sub">{tr('simUplinkInspect')}</span>
    <button type="button" id="simUplinkBgp" className="link" onClick={() => inspect('leaf01', NEIGHBORS)}>{tr('simUplinkBgp')}</button>
    <button type="button" id="simUplinkRoute" className="link" onClick={() => inspect('leaf01', routeCommand(network.dst + '/32'))}>{tr('simUplinkRoute')}</button>
    <button type="button" id="simUplinkPing" className="link" onClick={() => inspect('leaf01', FIRST_PING)}>{FIRST_PING}</button>
  </div>;
}

function SpinePaths({trace, prefix, inspect}: {trace: SpineTrace; prefix: string; inspect: Props['inspect']}){
  const {receiver, receiverAs, spines, leaves} = trace;
  return <div id="simGuidePaths" className="sim-guide-paths">
    <strong>{tr('simGuidePaths', {name: receiver})}</strong>
    <dl>
      {spines.map(({node, path, loop}) => {
        const {command, label} = bgpPrefixProbe(node, prefix);
        return <div key={node}>
          <dt><button type="button" className="link" title={command} onClick={() => inspect(node, command)}>{label}</button></dt>
          <dd>{path ? path.join(' ') : tr('simUplinkNoRoute')}{loop && <strong> · {tr('simGuideRejected')}</strong>}</dd>
        </div>;
      })}
    </dl>
    {spines.some(s => s.loop) && <p>{tr('simGuideAsLoop', {name: receiver, leafAs: receiverAs})}</p>}
    <dl>
      {leaves.map(({node, value, planned, matches}) => <div key={node}>
        <dt><button type="button" className="link" title="nv show router bgp" onClick={() => inspect(node, 'nv show router bgp')}>
          {tr('simInspectLocalAs', {name: node})}
        </button></dt>
        <dd>{value}{!matches && <strong> · {tr('simGuidePlannedAs', {leafAs: planned})}</strong>}</dd>
      </div>)}
    </dl>
  </div>;
}

function EcmpComparison({paths: {best, other}, inspect}: {paths: EcmpPaths; inspect: Props['inspect']}){
  const reason = best.asPath.length !== other.asPath.length ? 'simEcmpShorter'
    : best.routerId !== other.routerId ? 'simEcmpRouterId' : 'simEcmpTie';
  return <div id="simGuideEcmp" className="sim-guide-paths">
    <strong>{tr('simEcmpPaths')}</strong>
    <dl>
      {[best, other].map(({node, iface, asPath, routerId, plannedAs}) => <div key={node}>
        <dt>
          <b>{node} · {iface} · {tr(node === best.node ? 'simEcmpInstalled' : 'simEcmpAlternate')}</b><br />
          <button type="button" className="link" title="nv show router bgp" onClick={() => inspect(node, 'nv show router bgp')}>
            {tr('simInspectLocalAs', {name: node})}
          </button>
          {plannedAs !== undefined && <strong> · {tr('simGuidePlannedAs', {leafAs: plannedAs})}</strong>}
        </dt>
        <dd>{asPath.join(' ')}<br />Router ID · {routerId}</dd>
      </div>)}
    </dl>
    <p>{tr(reason, {spine: best.node})}</p>
  </div>;
}

function details(issue: FirstNetwork['blockers'][number]){
  switch (issue.kind){
    case 'cable':
    case 'bgp': {
      const {a, b} = issue.link;
      const path = `${a.node} ${a.iface} ↔ ${b.node} ${b.iface}`;
      return issue.kind === 'cable'
        ? {text: tr('simGuideCable', {path}), probes: [linkProbe(a)]}
        : {text: tr('simGuideBgp', {path}), probes: [neighborProbe(a), neighborProbe(b)]};
    }
    case 'disabled':
      return {text: tr('simEnablePort', {name: issue.end.node, port: issue.end.iface}), probes: [linkProbe(issue.end)]};
    case 'ecmp':
      return {text: tr('simEcmpMismatch', {prefix: issue.prefix}), probes: [bgpPrefixProbe('leaf01', issue.prefix)]};
    case 'route':
      return {text: tr('simGuideMissingHops', {peers: issue.missing.join(', ')}), probes: []};
    case 'source':
      return {text: tr('simGuideSource'), probes: [loopbackProbe('leaf01')]};
    case 'origin': {
      const {node, prefix, status} = issue;
      const key = status === 'address' ? 'simGuideNoAddress' : status === 'local' ? 'simGuideLocalRoute' : 'simGuideRedistribute';
      return {text: tr(key, {name: node, prefix}), probes: originProbes(node, prefix)};
    }
    case 'return': {
      const prefix = issue.source + '/32';
      return {text: tr('simGuideReturn'), probes: [
        {node: 'leaf02', command: routeCommand(prefix), label: tr('simGuideReturnProbe', {prefix})},
      ]};
    }
  }
}

export function GuideDiagnostics({network, inspect}: Props){
  return <>
    <ul id="simGuideIssues" aria-live="polite">
      {network.blockers.map(issue => {
        const {text, probes} = details(issue);
        return <li key={text}>
          {text}
          {probes.map(({node, command, label}) => <button key={node + command} type="button" className="link"
            title={command} onClick={() => inspect(node, command)}>{label}</button>)}
          {issue.kind === 'ecmp' && <EcmpComparison paths={issue.paths} inspect={inspect} />}
          {issue.kind === 'origin' && issue.status === 'local' &&
            <SpinePaths trace={issue.trace} prefix={issue.prefix} inspect={inspect} />}
        </li>;
      })}
    </ul>
    <GuideProbes network={network} inspect={inspect} />
  </>;
}
