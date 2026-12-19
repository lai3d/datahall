import {getLang, tr} from './i18n.ts';
import {starterLabUrl} from './lab-config.ts';
import type {FirstNetwork, FirstReading, FirstWalk} from './lab-first-checks.ts';

function traceText(sample: FirstWalk['before']){
  if (!sample) return tr('simFirstTraceSkipped');
  const hops = sample.hops.map(h => `${h.node} (${h.ip})`);
  return [
    'traceroute · ' + ['leaf01', ...hops].join(' → '),
    tr('simFirstPeers') + ' · ' + sample.peers.join(', '),
  ].join('\n');
}

// Only the final automatic check uses the current network. Earlier results belong to the probes.
export function firstDebrief(walk: FirstWalk, network: FirstNetwork){
  const {beforeChecks, afterChecks} = walk;
  if (walk.step !== 'done' || !network.both || !beforeChecks?.replied || !afterChecks?.replied) return;
  const {primaryPort, backupPort, primaryUp, backupUp, replied} = network;
  if (!primaryUp || !backupUp || !replied) return;
  const checks = (reading: FirstReading) => [
    `BGP ${primaryPort} ${reading.primaryUp ? 'established' : 'idle'}`,
    `BGP ${backupPort} ${reading.backupUp ? 'established' : 'idle'}`,
    'ping · ' + tr(reading.replied ? 'simPingOk' : 'simPingFail'),
  ].join(' | ');
  return (href: string) => [
    'DataHall · ' + tr('simFirstTitle') + '\nleaf01 → leaf02 · ' + network.dst + '/32',
    [tr('simFirstBefore'), checks(beforeChecks), traceText(walk.before)].join('\n'),
    [tr('simFirstAfter'), checks(afterChecks), traceText(walk.after)].join('\n'),
    [tr('simFirstRecovered'), checks({primaryUp, backupUp, replied}), tr('simFirstDone')].join('\n'),
    tr('simFirstStartOver') + '\n' + starterLabUrl(href, getLang(), 'first-checks'),
  ].join('\n\n');
}
