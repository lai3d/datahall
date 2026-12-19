import {getLang, tr} from './i18n.ts';
import {starterLabUrl} from './lab-config.ts';
import type {FirstNetwork} from './lab-first-checks.ts';
import {uplinkPhase, type UplinkDrill} from './lab-uplinks.ts';

const labels = ['simUplinkInitial', 'simUplinkOneDown', 'simUplinkBothDown', 'simUplinkOneBack', 'simUplinkBothBack'] as const;

// The table and copied text use the same recorded readings, including manual cable order.
export function uplinkTable({rows}: UplinkDrill, {primaryPort, backupPort, dst}: FirstNetwork){
  return {
    caption: `leaf01 → leaf02 · ${dst}/32`,
    columns: [tr('simUplinkStage'), 'BGP ' + primaryPort, 'BGP ' + backupPort, tr('simUplinkVia'), 'ping'],
    records: rows.map((r, i) => [
      tr(labels[i]),
      r.primaryUp ? 'established' : 'idle',
      r.backupUp ? 'established' : 'idle',
      r.peers.join(', ') || tr('simUplinkNoRoute'),
      tr(r.replied ? 'simPingOk' : 'simPingFail'),
    ]),
  };
}

export function uplinkDebrief(drill: UplinkDrill, network: FirstNetwork){
  if (uplinkPhase(drill) !== 'done' || !network.both) return;
  return (href: string) => {
    const {caption, columns, records} = uplinkTable(drill, network);
    return [
      'DataHall · ' + tr('simUplinkTitle') + '\n' + caption,
      [columns, ...records].map(row => row.join(' | ')).join('\n'),
      tr('simUplinkDone'),
      tr('simUplinkStartOver') + '\n' + starterLabUrl(href, getLang(), 'dual-uplink'),
    ].join('\n\n');
  };
}
