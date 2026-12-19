import type {Lab} from './lab-export.ts';
import {firstNetwork, type FirstNetwork} from './lab-first-checks.ts';
import {buildSim, solve} from './lab-sim.ts';

interface Reading {primaryUp: boolean; backupUp: boolean; peers: string[]; replied: boolean}
export const pathCounts = [2, 1, 0] as const;
type PathCount = typeof pathCounts[number];
export interface UplinkQuiz {example: Reading; choice?: PathCount; submitted: boolean; open: boolean}
export interface UplinkDrill {rows: Reading[]; quiz?: UplinkQuiz}
const phases = ['blocked', 'baseline', 'degraded', 'outage', 'reachable', 'done'] as const;
export const uplinkPhase = ({rows}: UplinkDrill) => phases[rows.length];

// Only count cable changes that agree with both BGP sessions, the installed route and the echo.
// A missing neighbor or broken return path requires a fresh, healthy baseline.
function reading(n: FirstNetwork): Reading | undefined{
  const {primaryUp, backupUp, peers, replied} = n;
  if (primaryUp !== !n.cut || backupUp !== !n.backupCut) return;
  const paths = Number(primaryUp) + Number(backupUp);
  if (peers.length !== paths || peers.includes('spine01') !== primaryUp || peers.includes('spine02') !== backupUp) return;
  if (replied !== (paths > 0) || n.unreachable !== (paths === 0)) return;
  return {primaryUp, backupUp, peers, replied};
}

// Record 2 → 1 → 0 → 1 → 2 paths. Accept either cable first. Skipping a recovery
// stage (e.g. reconnecting everything together) starts a new baseline.
export function syncUplinks(drill: UplinkDrill, network: FirstNetwork): UplinkDrill{
  const {rows} = drill, current = reading(network), last = rows.at(-1);
  if (!current) return last ? {rows: []} : drill;
  if (!last) return current.peers.length === 2 ? {rows: [current]} : drill;
  if (current.primaryUp === last.primaryUp && current.backupUp === last.backupUp) return drill;

  const phase = uplinkPhase(drill);
  if (current.peers.length === 2){
    return phase === 'reachable' ? {rows: [...rows, current]} : {rows: [current]};
  }
  if (current.peers.length === 1){
    if (phase === 'done') return {rows: [last, current]};
    if (phase === 'baseline' || phase === 'outage') return {rows: [...rows, current]};
  } else {
    if (phase === 'degraded') return {rows: [...rows, current]};
    if (phase === 'reachable') return {rows: rows.slice(0, -1)};
  }
  return {rows: []};
}

// A blocked drill may help reconnect the two target cables, never other links.
export function nextUplink(drill: UplinkDrill, n: FirstNetwork){
  const phase = uplinkPhase(drill);
  if (phase === 'done') return;
  const reconnect = phase === 'blocked' || phase === 'outage' || phase === 'reachable';
  if (n.cut === reconnect) return {link: n.link, port: n.primaryPort, spine: 'spine01', reconnect};
  if (n.backupCut === reconnect) return {link: n.backup, port: n.backupPort, spine: 'spine02', reconnect};
}

// Draw only on request. Use the starter configuration in isolation so live edits,
// terminal commands and the drill's five snapshots never become part of a question.
export function startUplinkQuiz(drill: UplinkDrill, lab: Lab, network: FirstNetwork, random = Math.random): UplinkDrill{
  if (uplinkPhase(drill) !== 'done') return drill;
  const {quiz} = drill;
  if (quiz && !quiz.open) return {...drill, quiz: {...quiz, open: true}};
  if (quiz && !quiz.submitted) return drill;

  const options = pathCounts.filter(count => count !== quiz?.example.peers.length);
  const paths = options[Math.floor(random() * options.length)];
  const {link, backup} = network;
  const down = paths === 2 ? [] : paths === 0 ? [link, backup] : [random() < 0.5 ? link : backup];
  const state = {links: Object.fromEntries(down.map(i => [i, {down: true, at: 0}]))};
  const sim = buildSim(lab);
  const sample = firstNetwork(sim, solve(sim, state), state);
  const example = sample && reading(sample);
  if (!example || example.peers.length !== paths) return drill;
  return {...drill, quiz: {example, submitted: false, open: true}};
}

export function quizResult({example, choice, submitted}: UplinkQuiz){
  if (!submitted || choice === undefined) return;
  return {correct: choice === example.peers.length, paths: example.peers.length};
}
