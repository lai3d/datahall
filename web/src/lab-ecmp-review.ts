import {getLang, tr} from './i18n.ts';
import {starterLabUrl} from './lab-config.ts';
import type {checkEcmp} from './lab-ecmp.ts';

type EcmpCheck = ReturnType<typeof checkEcmp>;
export interface EcmpComparison {initial: EcmpCheck; current: EcmpCheck}

export function ecmpTable({initial, current}: EcmpComparison){
  return {
    caption: `leaf01 → leaf02 · ${current.prefix}`,
    columns: [tr('simUplinkStage'), tr('simEcmpLearned'), tr('simUplinkVia'), 'ping'],
    records: [initial, current].map(({reading: {learned, peers, replied}}, i) => ({
      stage: tr(i === 0 ? 'simUplinkInitial' : 'simCurrent'),
      learned, hops: peers.join(', ') || tr('simUplinkNoRoute'),
      ping: tr(replied ? 'simPingOk' : 'simPingFail'), replied,
    })),
  };
}

// The original fault and applied results are independent of terminal history and pending edits.
export function ecmpDebrief(comparison: EcmpComparison){
  const {initial, current} = comparison;
  if (!current.complete) return;
  return (href: string) => {
    const {caption, columns, records} = ecmpTable(comparison);
    const routes = records.map(({stage, learned, hops, ping}) => [stage, learned, hops, ping]);
    const plan = [tr('simDevices'), tr('simEcmpPlan'), ...records.map(r => r.stage)];
    const numbers = current.plan.map(({node, planned, value}, i) =>
      [node, planned, initial.plan[i].value ?? tr('simAsUnset'), value ?? tr('simAsUnset')]);
    return [
      'DataHall · ' + tr('simEcmpTitle') + '\n' + caption,
      [columns, ...routes].map(row => row.join(' | ')).join('\n'),
      [plan, ...numbers].map(row => row.join(' | ')).join('\n'),
      tr('simEcmpDone'),
      tr('simEcmpStartOver') + '\n' + starterLabUrl(href, getLang(), 'ecmp'),
    ].join('\n\n');
  };
}
