// The per-switch fabric.txt is both the answer key and the vocabulary of the exercise.
// Keep names and address assignments tied to the plan. AS numbers may be changed to practice mismatches.
import type {Lang} from './i18n.ts';
import type {Lab, LabLink} from './lab-export.ts';
import {evpnStart} from './lab-evpn.ts';
import type {SimDevice} from './lab-sim.ts';

const FAULTS = ['repair', 'as-mismatch', 'missing-route'] as const;
type Fault = typeof FAULTS[number];
type PeerFault = 'missing-peer' | 'missing-local-as';
type RouteFault = 'forward-route' | 'missing-route';
type ChallengeMode = 'challenge' | 'peer-challenge' | 'route-challenge';
export type LabMode = 'ready' | 'ecmp' | 'empty' | 'roce' | 'evpn' | 'evpn-l3' | 'disabled-uplink' | PeerFault | RouteFault | Fault | ChallengeMode;
// A missing return route can be a numbered case or a blind round. Keep the round type explicit.
export type Challenge = {target: LabLink} & (
  | {mode?: 'challenge'; fault: Fault}
  | {mode: 'peer-challenge'; fault: PeerFault}
  | {mode: 'route-challenge'; fault: RouteFault}
);
export type LabSetup = Exclude<LabMode, ChallengeMode> | Challenge;

export function challengeMode({mode}: Challenge): ChallengeMode{
  return mode ?? 'challenge';
}

// Pick once per round. Restart reuses the same pair and Next avoids repeating the last fault.
export function drawChallenge(lab: Lab, previous?: Challenge, random = Math.random): Challenge | undefined{
  const links = lab.links.filter(l => l.kind === 'trunk');
  if (!links.length) return undefined;
  const faults = FAULTS.filter(f => f !== previous?.fault);
  return {fault: faults[Math.floor(random() * faults.length)], target: links[Math.floor(random() * links.length)]};
}

// Keep the same uplink for both causes so the target cannot give away the answer.
export function roundSetup(lab: Lab, mode: LabMode, previous?: Challenge, redraw = false, random = Math.random): LabSetup{
  if (mode !== 'challenge' && mode !== 'peer-challenge' && mode !== 'route-challenge') return mode;
  const current = previous && challengeMode(previous) === mode ? previous : undefined;
  if (current && !redraw) return current;
  if (mode === 'challenge') return drawChallenge(lab, current, random) ?? 'ready';
  const target = repairLink(lab);
  if (!target) return 'ready';
  if (mode === 'route-challenge'){
    const forward = current ? current.fault === 'missing-route' : random() < 0.5;
    return {mode, target, fault: forward ? 'forward-route' : 'missing-route'};
  }
  const missingPeer = current ? current.fault === 'missing-local-as' : random() < 0.5;
  return {mode, target, fault: missingPeer ? 'missing-peer' : 'missing-local-as'};
}

// Public v1 case numbers belong to the two-rack GB300 starter. Keep these assignments stable
// across link reordering and UI changes. The URL need not spell out the answer.
const CASES = [
  {leaf: 'leaf01', spine: 'spine01', repair: '07', 'as-mismatch': '18', 'missing-route': '02'},
  {leaf: 'leaf01', spine: 'spine02', repair: '12', 'as-mismatch': '03', 'missing-route': '21'},
  {leaf: 'leaf02', spine: 'spine01', repair: '16', 'as-mismatch': '08', 'missing-route': '23'},
  {leaf: 'leaf02', spine: 'spine02', repair: '01', 'as-mismatch': '15', 'missing-route': '10'},
  {leaf: 'leaf03', spine: 'spine01', repair: '24', 'as-mismatch': '04', 'missing-route': '13'},
  {leaf: 'leaf03', spine: 'spine02', repair: '06', 'as-mismatch': '20', 'missing-route': '09'},
  {leaf: 'leaf04', spine: 'spine01', repair: '14', 'as-mismatch': '11', 'missing-route': '17'},
  {leaf: 'leaf04', spine: 'spine02', repair: '05', 'as-mismatch': '22', 'missing-route': '19'},
].flatMap(row => FAULTS.map(fault => ({leaf: row.leaf, spine: row.spine, fault, id: row[fault]})));

export function starterCaseId(round: Challenge): string | undefined{
  if (challengeMode(round) !== 'challenge') return;
  const {target, fault} = round;
  return CASES.find(c => c.leaf === target.a.node && c.spine === target.b.node && c.fault === fault)?.id;
}

export const caseParam = (id: string) => 'case-v1-' + id;

export function readStarterCase(lab: Lab, param: string): Challenge | undefined{
  const c = CASES.find(c => param === caseParam(c.id));
  if (!c) return undefined;
  const target = lab.links.find(l => l.kind === 'trunk' && l.a.node === c.leaf && l.b.node === c.spine);
  return target && {fault: c.fault, target};
}

export function starterCaseUrl(href: string, lang: Lang, id: string): string{
  return starterLabUrl(href, lang, caseParam(id));
}

export function starterLabUrl(href: string, lang: Lang, param: string): string{
  const url = new URL(href);
  url.username = url.password = '';
  url.hash = url.search = '';
  url.searchParams.set('lang', lang);
  url.searchParams.set('lab', param);
  return url.href;
}

// Mixed practice schedules existing blind challenges. It never changes the simulated device modes.
export type PracticeMode = LabMode | 'mixed';
export type StarterGuide = 'first-checks' | 'dual-uplink';
export type StarterRequest = PracticeMode | {caseParam: string} | {guide: StarterGuide};
// A bare ?lab and unrelated query values still open the configured starter.
export function starterMode(param: string | null): StarterRequest | null{
  if (param === null) return null;
  if (param === 'first-checks' || param === 'dual-uplink') return {guide: param};
  if (param.startsWith('case-')) return {caseParam: param};
  return param === 'ecmp' || param === 'mixed' || param === 'challenge' || param === 'peer-challenge' || param === 'route-challenge'
    || param === 'repair' || param === 'as-mismatch' || param === 'missing-route'
    || param === 'forward-route' || param === 'disabled-uplink' || param === 'missing-peer' || param === 'missing-local-as'
    || param === 'empty' || param === 'roce' || param === 'evpn' || param === 'evpn-l3' ? param : 'ready';
}

export function repairLink(lab: Lab){
  return lab.links.find(l => l.kind === 'trunk');
}

const peer = 'vrf default router bgp neighbor ';
export const REDISTRIBUTE = 'vrf default router bgp address-family ipv4-unicast redistribute connected';
export function initialCommands(lab: Lab, node: string, mode: Exclude<LabMode, ChallengeMode>, target: LabLink | undefined, variant = 0): string[]{
  const reference = lab.commands[node] ?? [];
  if (mode === 'empty') return reference.filter(line => line.startsWith('nv set system hostname '));
  if (mode === 'ready') return reference;
  // Only the starter offers this exercise. Keep fabric.txt as the unmodified plan.
  if (mode === 'ecmp') return node === 'spine02' ? reference.map(line =>
    line.startsWith('nv set router bgp autonomous-system ') ? 'nv set router bgp autonomous-system 65210' : line) : reference;
  if (mode === 'roce') return roceStart(lab, node, variant);
  if (mode === 'evpn' || mode === 'evpn-l3') return evpnStart(lab, node, variant, mode === 'evpn-l3');
  if (!target) return reference;

  if (mode === 'missing-local-as'){
    return node === target.b.node ? reference.filter(line => !line.startsWith('nv set router bgp autonomous-system ')) : reference;
  }

  // An unnumbered uplink has a separate interface command and BGP neighbor.
  if (mode === 'disabled-uplink'){
    return node === target.b.node ? reference.filter(line => line !== `nv set interface ${target.b.iface}`) : reference;
  }

  // Withdraw connected routes at the origin of the missing prefix, leaving the plan intact.
  if (mode === 'missing-route' || mode === 'forward-route'){
    const origin = mode === 'forward-route' ? target.b : target.a;
    return node === origin.node ? reference.filter(line => line !== 'nv set ' + REDISTRIBUTE) : reference;
  }
  const end = mode === 'missing-peer' ? target.b : target.a;
  if (end.node !== node) return reference;
  const neighbor = `nv set ${peer}${end.iface} remote-as`;
  if (mode === 'repair' || mode === 'missing-peer') return reference.filter(line => !line.startsWith(neighbor + ' '));
  const spine = lab.nodes.find(n => n.name === target.b.node)!;
  return reference.map(line => line.startsWith(neighbor + ' ') ? `${neighbor} ${spine.asn! + 1}` : line);
}

export function configDiff(applied: string[], pending: string[]): string[]{
  const before = new Set(applied), after = new Set(pending);
  return [...applied.filter(l => !after.has(l)).map(l => '- ' + l), ...pending.filter(l => !before.has(l)).map(l => '+ ' + l)];
}

const validAs = (s: string) => /^[1-9]\d{0,9}$/.test(s) && Number(s) < 4294967295;

// Return a new candidate, or null for a command outside the modeled subset. A setting is replaced
// by its full path, so editing swp1 never touches swp10. Replaying the reference is idempotent.
export function editCommands(d: SimDevice, reference: string[], current: string[], unset: boolean, path: string): string[] | null{
  const line = 'nv set ' + path;
  const remove = (key: string) => current.filter(l => l !== key && !l.startsWith(key + ' '));
  const change = (key: string) => unset ? remove(key) : current.includes(line) ? current : [...remove(key), line];
  const port = /^interface (\S+)(?: ip address(?: (\S+))?)?$/.exec(path);
  if (port){
    const [, name, addr] = port;
    if (name !== 'lo' && !d.ports.some(p => p.name === name)) return null;
    const key = 'nv set interface ' + name;
    if (line === key){
      if (unset) return remove(key);
      return current.some(l => l === key || l.startsWith(key + ' ')) ? current : [...current, key];
    }
    if (addr && !reference.includes(line)) return null;
    if (unset) return current.map(l => l.startsWith(key + ' ip address ') ? key : l);
    return addr ? change(key) : null;
  }
  const neighbor = /^vrf default router bgp neighbor (\S+)(?: remote-as(?: (\S+))?)?$/.exec(path);
  if (neighbor){
    const [, iface, asn] = neighbor, key = 'nv set ' + peer + iface;
    if (!reference.includes(key + ' remote-as external')) return null;
    if (asn && asn !== 'external' && !validAs(asn)) return null;
    if (unset && asn && !current.includes(line)) return current;
    return unset || asn ? change(key) : null;
  }
  const router = /^router bgp (autonomous-system|router-id)(?: (\S+))?$/.exec(path);
  if (router){
    const [, field, value] = router;
    if (value && !(field === 'autonomous-system' ? validAs(value) : reference.includes(line))) return null;
    if (unset && value && !current.includes(line)) return current;
    return unset || value ? change('nv set router bgp ' + field) : null;
  }
  if (path === 'system hostname ' + d.name && !unset) return current;
  if (path === REDISTRIBUTE) return change(line);
  return null;
}

// Offer the planned values even on a blank switch, where show-completion has no configured neighbors.
export function editOptions(reference: string[], tokens: string[]): string[]{
  const unset = tokens[0] === 'unset';
  const paths = reference.map(line => line.split(' ').slice(2));
  const matched = paths.filter(parts => !(unset && parts[0] === 'system') &&
    tokens.slice(1).every((word, i) => parts[i] === word));
  return [...new Set(matched.map(parts => parts[tokens.length - 1]).filter(Boolean))];
}

// ---- RoCE and adaptive routing: the commands of roce-practice.txt ----
const AR = 'router adaptive-routing';
const ROCE_MODE = 'nv set qos roce mode ';
// The RoCE exercise starts from a working fabric with roce-practice.txt applied everywhere, except for two settings:
// the last spine runs RoCE in lossy mode, and one leaf uplink is left out of adaptive routing
// Each RoCE case changes two settings of the plan, on two switches. Leaves and spines are picked by position, so the
// cases work on any plane; `off` drops RoCE altogether and `global` the switch-wide adaptive routing
export type RoceFault = {node: string; kind: 'lossy' | 'off' | 'global' | 'port'; iface?: string};
type Pick = {role: 'leaf' | 'spine'; at: number; kind: RoceFault['kind']; port?: 'first' | 'last'};
const ROCE_CASES: Pick[][] = [
  [{role: 'spine', at: -1, kind: 'lossy'}, {role: 'leaf', at: 1, kind: 'port', port: 'first'}],
  [{role: 'leaf', at: 0, kind: 'off'}, {role: 'spine', at: 0, kind: 'port', port: 'last'}],
  [{role: 'spine', at: 0, kind: 'global'}, {role: 'leaf', at: 2, kind: 'lossy'}],
  [{role: 'leaf', at: -1, kind: 'port', port: 'last'}, {role: 'spine', at: -1, kind: 'port', port: 'first'}],
  [{role: 'leaf', at: 1, kind: 'global'}, {role: 'spine', at: -1, kind: 'off'}],
];
export const ROCE_ROUNDS = ROCE_CASES.length;
export function roceFaults(lab: Lab, variant = 0): RoceFault[]{
  const picks = ROCE_CASES[((variant % ROCE_ROUNDS) + ROCE_ROUNDS) % ROCE_ROUNDS]!;
  return picks.flatMap(({role, at, kind, port}) => {
    const nodes = lab.nodes.filter(n => n.role === role);
    const node = nodes.at(at % Math.max(1, nodes.length));
    const ports = node ? (lab.practice[node.name] ?? []).filter(l => l.startsWith('nv set interface ')).map(l => l.split(' ')[3]!) : [];
    if (!node || (kind === 'port' && !ports.length)) return [];
    return [kind === 'port' ? {node: node.name, kind, iface: port === 'last' ? ports.at(-1)! : ports[0]!} : {node: node.name, kind}];
  });
}
function roceStart(lab: Lab, node: string, variant = 0): string[]{
  const mine = roceFaults(lab, variant).filter(f => f.node === node);
  const practice = (lab.practice[node] ?? []).flatMap(l => {
    for (const f of mine){
      if (f.kind === 'lossy' && l === ROCE_MODE + 'lossless') return [ROCE_MODE + 'lossy'];
      if (f.kind === 'off' && l.startsWith('nv set qos ')) return [];
      if (f.kind === 'global' && l.startsWith(`nv set ${AR} `)) return [];
      if (f.kind === 'port' && l.startsWith(`nv set interface ${f.iface} ${AR} `)) return [];
    }
    return [l];
  });
  return [...(lab.commands[node] ?? []), ...practice];
}

// Like editCommands, for the settings in roce-practice.txt. Adaptive routing takes the spelling the lab's image uses
// (`state enabled` or `enable on`), and only on the ports the plan names
export function editRoce(practice: string[], current: string[], unset: boolean, path: string): string[] | null{
  const line = 'nv set ' + path;
  const remove = (key: string) => current.filter(l => l !== key && !l.startsWith(key + ' '));
  const put = (key: string, full: string) => current.includes(full) ? current : [...remove(key), full];
  const roce = /^qos(?: roce(?: mode(?: (\S+))?)?)?$/.exec(path);
  if (roce){
    const mode = roce[1], has = current.some(l => l.startsWith(ROCE_MODE));
    if (mode && mode !== 'lossless' && mode !== 'lossy') return null;
    if (path === 'qos' && !unset) return null;
    if (unset) return !path.includes(' mode') ? remove('nv set qos') : !has || (mode && !current.includes(line)) ? current : put('nv set qos', ROCE_MODE + 'lossless');
    // `nv set qos roce` turns RoCE on in lossless mode and leaves a mode already chosen alone
    return mode ? put('nv set qos', line) : path === 'qos roce' ? (has ? current : [...current, ROCE_MODE + 'lossless']) : null;
  }
  const form = practice.find(l => l.startsWith(`nv set ${AR} `))?.split(' ')[4];   // state | enable
  const ar = new RegExp(`^(?:interface (\\S+) )?${AR}(?: (\\S+)(?: (\\S+))?)?$`).exec(path);
  if (ar && form){
    const [, iface, word, value] = ar, key = `nv set ${iface ? `interface ${iface} ` : ''}${AR}`;
    if (iface && !practice.some(l => l.startsWith(key + ' '))) return null;
    if (word && word !== form) return null;
    if (value && !(form === 'state' ? ['enabled', 'disabled'] : ['on', 'off']).includes(value)) return null;
    if (unset) return value && !current.includes(line) ? current : remove(key);
    return value ? put(key, line) : null;
  }
  return null;
}
