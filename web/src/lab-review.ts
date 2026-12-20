import {getLang, tr} from './i18n.ts';
import {configDiff, REDISTRIBUTE, starterCaseUrl, starterLabUrl, type Challenge} from './lab-config.ts';
import type {LabEnd, LabLink} from './lab-export.ts';
import {adminUp, type checkRepair, type Sim} from './lab-sim.ts';

// Match each switch's nv config diff in topology order. The applied commands
// can differ from the reference plan even before a learner edits the switch.
export function stagedChanges({names, devices, pending}: Pick<Sim, 'names' | 'devices' | 'pending'>){
  return names.filter(name => Object.hasOwn(pending, name)).map(name => ({
    name, lines: configDiff(devices[name].commands, pending[name]),
  }));
}

// Only these localized choices can enter a blind debrief. Never copy raw input or terminal output.
export function diagnosisOptions(mode: 'route-challenge' | 'peer-challenge'){
  return mode === 'route-challenge' ? [
    {value: 'forward-route', label: tr('simForwardExercise'), evidence: tr('simBlindForward')},
    {value: 'missing-route', label: tr('simMissingReturn'), evidence: tr('simBlindReturn')},
  ] as const : [
    {value: 'missing-peer', label: tr('simMissingPeer'), evidence: tr('simBlindPeer')},
    {value: 'missing-local-as', label: tr('simMissingLocalAs'), evidence: tr('simBlindAs')},
  ] as const;
}

interface ReviewOptions {caseId?: string; starter?: boolean; diagnosis?: string}

// A numbered case links to the exact fault. Blind rounds always link to a fresh draw.
export function challengeReview({mode, fault, target}: Challenge, checks: ReturnType<typeof checkRepair>,
  {caseId, starter, diagnosis}: ReviewOptions = {}){
  if (!checks.complete) return;
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
  if (mode === 'route-challenge' || mode === 'peer-challenge'){
    const route = mode === 'route-challenge';
    const cause = route
      ? tr(fault === 'forward-route' ? 'simReviewForward' : 'simReviewReturn',
          {leaf, spine, prefix: checks.prefix, spinePrefix: checks.spinePrefix})
      : tr(fault === 'missing-peer' ? 'simReviewMissingPeer' : 'simReviewMissingAs',
          {leaf, spine, port: target.b.iface, spineAs: checks.spineAs});
    const choices = diagnosisOptions(mode);
    const original = choices.find(c => c.value === fault)!;
    const prediction = choices.find(c => c.value === diagnosis);
    const feedback = prediction && tr(prediction.value === fault ? 'simDiagnosisRight' : 'simDiagnosisWrong');
    // Custom designs share only role-level evidence, without names, addresses, ports or fabric size.
    const debrief = (href: string) => [
      'DataHall · ' + tr(route ? 'simRouteChallenge' : 'simPeerChallenge'),
      ...(prediction ? [[tr('simDiagnosis'), prediction.label, feedback].join(' · ')] : []),
      `${tr('simOriginalFault')} · ${original.label}`,
      starter ? cause : original.evidence,
      tr(route ? 'simBlindRouteChecks' : 'simBlindPeerChecks'),
      tr('simBlindLink'),
      starterLabUrl(href, getLang(), mode),
    ].join('\n');
    return {cause, feedback, debrief};
  }
  const cause = tr(fault === 'repair' ? 'simReviewNeighbor' : fault === 'as-mismatch' ? 'simReviewAs' : 'simReviewRoute',
    {leaf, spine, port});
  const debrief = caseId ? (href: string) => [
    'DataHall · GB300 · ' + tr('simCase', {id: caseId}),
    cause,
    tr('simDebriefChecks', {leaf, spine, prefix: checks.prefix}),
    starterCaseUrl(href, getLang(), caseId),
  ].join('\n') : undefined;
  return {cause, debrief};
}

export const neighborCommand = (port: string) => `nv show vrf default router bgp neighbor ${port}`;
export const routeCommand = (prefix: string) => `nv show vrf default router rib ipv4 route ${prefix}`;

interface Probe {node: string; command: string; label: string}
interface GuidedRepair {node: string; command: string; text: string; probe?: Probe}

interface ExerciseHint {
  inspect: string;
  explain: string;
  probes?: Probe[];
}

export function linkProbe({node, iface}: LabEnd){
  return {node, command: `nv show interface ${iface} link`, label: tr('simInspectLink', {name: node, port: iface})};
}

export function loopbackProbe(node: string){
  return {node, command: 'nv show interface lo ip address', label: tr('simInspectLoopback', {name: node})};
}

export function bgpPrefixProbe(node: string, prefix: string){
  return {node, command: `nv show vrf default router bgp address-family ipv4-unicast route ${prefix}`,
    label: tr('simInspectBgpPrefix', {name: node, prefix})};
}

export function originProbes(node: string, prefix: string){
  return [loopbackProbe(node), bgpPrefixProbe(node, prefix)];
}

export function neighborProbe({node, iface}: LabEnd){
  return {node, command: neighborCommand(iface), label: tr('simInspectNeighbor', {name: node, port: iface})};
}

function neighborRepair({node, iface}: LabEnd, missing: boolean){
  return {
    node, command: `nv set vrf default router bgp neighbor ${iface} remote-as external`,
    text: tr(missing ? 'simRepairHint' : 'simAsHint', {name: node, port: iface}),
  };
}

// Only guided exercises offer a command. Use the applied configuration to pick its terminal.
export function guidedRepair(sim: Sim, target: LabLink, checks: ReturnType<typeof checkRepair>): GuidedRepair | undefined{
  const {session, complete, asMatch, spinePrefix} = checks;
  const {mode} = sim;
  if (sim.challenge || complete) return;
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
  if (mode === 'missing-local-as' && sim.devices[spine].asn !== checks.spineAs) return {
    node: spine, command: `nv set router bgp autonomous-system ${checks.spineAs}`,
    text: tr('simRestoreLocalAs', {spine, spineAs: checks.spineAs}),
  };
  if (!asMatch) return;
  if (mode === 'disabled-uplink'){
    const disabled = [target.a, target.b].find(e => !adminUp(sim.devices[e.node], e.iface));
    if (disabled) return {
      node: disabled.node, command: `nv set interface ${disabled.iface}`,
      text: tr('simEnablePort', {name: disabled.node, port: disabled.iface}),
    };
    if (session?.reason === 'Interface down') return; // Reconnect the cable in the topology.
  }
  if (!session) return neighborRepair(target.a, true);
  if (mode === 'missing-peer' || mode === 'missing-local-as'){
    const remote = sim.devices[spine].neighbors[target.b.iface];
    if (session.reason === 'Waiting for peer' && remote === undefined) return neighborRepair(target.b, true);
    if (session.reason === 'Bad peer AS' && typeof remote === 'number' && remote !== checks.leafAs)
      return neighborRepair(target.b, false);
  }
  if (session.reason === 'Bad peer AS') return neighborRepair(target.a, false);
  const command = `nv set ${REDISTRIBUTE}`;
  if (!sim.devices[leaf].redistributeConnected) return {node: leaf, command, text: tr('simRouteHint', {leaf, port})};
  if (mode === 'forward-route' && session.up && !sim.devices[spine].redistributeConnected) return {
    node: spine, command, text: tr('simForwardHint', {spine, prefix: spinePrefix}), probe: loopbackProbe(spine),
  };
}

// The learner may have changed the configuration or cut a link. Read the current checks,
// keeping the original fault exclusively for the post-repair review.
export function challengeHints(target: LabLink, checks: ReturnType<typeof checkRepair>): ExerciseHint | undefined{
  if (checks.complete) return;
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
  const {session, prefix, returnRoute, asMatch, leafAs, spineAs} = checks;
  const asHint = asMatch ? undefined : {
    inspect: tr('simHintInspectAs', {leaf, spine}),
    explain: tr('simHintReadLocal', {leaf, spine, leafAs, spineAs}),
  };
  const inspect = asHint?.inspect ?? tr('simHintInspect', {leaf, port, spine, prefix});
  // A spine without a local AS can still have a configured neighbor. Keep both checks available.
  if (session?.reason === 'Waiting for peer') return {
    inspect,
    explain: [tr('simHintReadPeer', {spine, port: target.b.iface}), asHint?.explain].filter(Boolean).join(' '),
    probes: [neighborProbe(target.b)],
  };
  if (asHint) return asHint;
  if (!session) return {inspect, explain: tr('simHintReadMissing', {leaf, port})};
  if (session.reason === 'Interface down') return {
    inspect, explain: tr('simHintReadLink', {leaf, spine}),
    probes: [target.a, target.b].map(linkProbe),
  };
  if (session.reason === 'Bad peer AS') return {
    inspect, explain: tr('simHintReadAs', {leaf, spine}),
    probes: [target.a, target.b].map(neighborProbe),
  };
  if (!session.up) return {inspect, explain: tr('simIdle', {leaf, spine})};
  if (!returnRoute) return {
    inspect,
    explain: tr(session.sent === 0 ? 'simHintReadZero' : 'simHintReadRoute', {leaf, spine, prefix}),
    probes: originProbes(leaf, prefix),
  };
  const {spinePrefix} = checks;
  return {
    inspect, explain: tr('simHintReadPing', {leaf, spine, prefix: spinePrefix}),
    probes: [
      {node: leaf, command: routeCommand(spinePrefix), label: tr('simInspectForwardRoute', {name: leaf, prefix: spinePrefix})},
      loopbackProbe(spine),
    ],
  };
}
