import {tr} from './i18n.ts';
import {FIRST_PING, NEIGHBORS, type FirstNetwork} from './lab-first-checks.ts';
import {linkProbe, loopbackProbe, neighborProbe, originProbes, routeCommand} from './lab-review.ts';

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
      {network.blockers.map(details).map(({text, probes}) => <li key={text}>
        {text}
        {probes.map(({node, command, label}) => <button key={node + command} type="button" className="link"
          title={command} onClick={() => inspect(node, command)}>{label}</button>)}
      </li>)}
    </ul>
    <GuideProbes network={network} inspect={inspect} />
  </>;
}
