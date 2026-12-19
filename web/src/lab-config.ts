// The per-switch fabric.txt is both the answer key and the vocabulary of the exercise.
// Keep names and address assignments tied to the plan. AS numbers may be changed to practice mismatches.
import type {Lang} from './i18n.ts';
import type {Lab, LabLink} from './lab-export.ts';
import type {SimDevice} from './lab-sim.ts';

const FAULTS = ['repair', 'as-mismatch', 'missing-route'] as const;
type Fault = typeof FAULTS[number];
export type LabMode = 'ready' | 'empty' | Fault | 'challenge';
export interface Challenge {fault: Fault; target: LabLink}

// Pick once per round. Restart reuses the same pair and Next avoids repeating the last fault.
export function drawChallenge(lab: Lab, previous?: Challenge, random = Math.random): Challenge | undefined{
  const links = lab.links.filter(l => l.kind === 'trunk');
  if (!links.length) return undefined;
  const faults = FAULTS.filter(f => f !== previous?.fault);
  return {fault: faults[Math.floor(random() * faults.length)], target: links[Math.floor(random() * links.length)]};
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

export function starterCaseId({target, fault}: Challenge): string | undefined{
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
  const url = new URL(href);
  url.username = url.password = '';
  url.hash = url.search = '';
  url.searchParams.set('lang', lang);
  url.searchParams.set('lab', caseParam(id));
  return url.href;
}

export type StarterRequest = LabMode | {caseParam: string};
// A bare ?lab and unrelated query values still open the configured starter.
export function starterMode(param: string | null): StarterRequest | null{
  if (param === null) return null;
  if (param.startsWith('case-')) return {caseParam: param};
  return param === 'challenge' || param === 'repair' || param === 'as-mismatch' || param === 'missing-route' || param === 'empty' ? param : 'ready';
}

export function repairLink(lab: Lab){
  return lab.links.find(l => l.kind === 'trunk');
}

const peer = 'vrf default router bgp neighbor ';
export const REDISTRIBUTE = 'vrf default router bgp address-family ipv4-unicast redistribute connected';
export function initialCommands(lab: Lab, node: string, mode: Exclude<LabMode, 'challenge'>, target: LabLink | undefined): string[]{
  const reference = lab.commands[node] ?? [];
  if (mode === 'empty') return reference.filter(line => line.startsWith('nv set system hostname '));
  if (mode === 'ready') return reference;
  if (!target || target.a.node !== node) return reference;

  // Change only the applied leaf configuration. The solver derives the fault on both ends.
  if (mode === 'missing-route') return reference.filter(line => line !== 'nv set ' + REDISTRIBUTE);
  const neighbor = `nv set ${peer}${target.a.iface} remote-as`;
  if (mode === 'repair') return reference.filter(line => !line.startsWith(neighbor + ' '));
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
