import {getLang, tr} from './i18n.ts';
import {configDiff, starterCaseUrl, type Challenge} from './lab-config.ts';
import type {LabLink} from './lab-export.ts';
import type {checkRepair, Sim} from './lab-sim.ts';

// Match each switch's nv config diff in topology order. The applied commands
// can differ from the reference plan even before a learner edits the switch.
export function stagedChanges({names, devices, pending}: Pick<Sim, 'names' | 'devices' | 'pending'>){
  return names.filter(name => Object.hasOwn(pending, name)).map(name => ({
    name, lines: configDiff(devices[name].commands, pending[name]),
  }));
}

// Keep the on-screen explanation and the copied debrief tied to the same verified repair.
// Only the starter supplies a public case number. Build the text on demand from these fields alone.
export function challengeReview({fault, target}: Challenge, checks: ReturnType<typeof checkRepair>, caseId?: string){
  if (!checks.complete) return;
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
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

// The learner may have changed the configuration or cut a link. Read the current checks,
// keeping the original fault exclusively for the post-repair review.
export function challengeHints(target: LabLink, checks: ReturnType<typeof checkRepair>){
  if (checks.complete) return;
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
  const {session, prefix, returnRoute, asMatch, leafAs, spineAs} = checks;
  if (!asMatch) return {
    inspect: tr('simHintInspectAs', {leaf, spine}),
    explain: tr('simHintReadLocal', {leaf, spine, leafAs, spineAs}),
  };

  const inspect = tr('simHintInspect', {leaf, port, spine, prefix});
  if (!session) return {inspect, explain: tr('simHintReadMissing', {leaf, port})};
  if (session.reason === 'Interface down') return {
    inspect, explain: tr('simHintReadLink', {leaf, spine}),
    probes: [target.a, target.b].map(({node, iface}) => ({
      node, command: `nv show interface ${iface} link`, label: tr('simInspectLink', {name: node, port: iface}),
    })),
  };
  if (session.reason === 'Waiting for peer') return {inspect, explain: tr('simHintReadPeer', {spine, port: target.b.iface})};
  if (session.reason === 'Bad peer AS') return {
    inspect, explain: tr('simHintReadAs', {leaf, spine}),
    probes: [target.a, target.b].map(({node, iface}) => ({
      node, command: neighborCommand(iface), label: tr('simInspectNeighbor', {name: node, port: iface}),
    })),
  };
  if (!returnRoute) return {inspect, explain: tr(session.sent === 0 ? 'simHintReadZero' : 'simHintReadRoute', {leaf, spine, prefix})};
  return {inspect, explain: tr('simHintReadPing', {leaf, spine})};
}
