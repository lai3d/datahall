import {getLang, tr} from './i18n.ts';
import {starterCaseUrl, type Challenge} from './lab-config.ts';
import type {checkRepair} from './lab-sim.ts';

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
