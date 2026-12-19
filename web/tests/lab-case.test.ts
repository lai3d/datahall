import {describe, expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {caseParam, readStarterCase, starterCaseId, starterCaseUrl, starterLabUrl, starterMode} from '../src/lab-config.ts';
import {starterLab} from '../src/lab-export.ts';
import {buildSim, checkRepair, solve, START} from '../src/lab-sim.ts';

const lab = starterLab(CAT, CABLES)!;

describe('GB300 starter case links', () => {
  it('round-trips all 24 faults and links even if the links change order', () => {
    const ids = new Set<string>();
    const reversed = {...lab, links: [...lab.links].reverse()};
    for (const target of lab.links.filter(l => l.kind === 'trunk')){
      for (const fault of ['repair', 'as-mismatch', 'missing-route'] as const){
        const id = starterCaseId({fault, target})!;
        expect(id).toMatch(/^\d{2}$/);
        ids.add(id);
        const param = caseParam(id);
        expect(starterMode(param)).toEqual({caseParam: param});
        expect(readStarterCase(reversed, param)).toEqual({fault, target});
        const sim = buildSim(lab, readStarterCase(lab, param)!);
        const status = checkRepair(sim, solve(sim, START), target);
        expect(status.complete).toBe(false);
        expect(status.session?.reason).toBe(fault === 'repair' ? undefined : fault === 'as-mismatch' ? 'Bad peer AS' : '');
      }
    }
    expect([...ids].sort()).toEqual(Array.from({length: 24}, (_, i) => String(i + 1).padStart(2, '0')));
  });

  it('preserves the public v1 mapping and excludes editor state from the copied URL', () => {
    const href = 'https://example.test/editor/index.html?lab=challenge&campaign=private&lang=en#layout=4,2,gb300:0.3';
    const url = starterCaseUrl(href, 'zh', '18');
    expect(url).toBe('https://example.test/editor/index.html?lang=zh&lab=case-v1-18');
    expect(readStarterCase(lab, new URL(url).searchParams.get('lab')!)).toMatchObject({
      fault: 'as-mismatch', target: {a: {node: 'leaf01', iface: 'swp3'}, b: {node: 'spine01'}},
    });
  });

  it('rejects unknown cases, unsupported versions and missing links', () => {
    for (const param of ['case-v1-00', 'case-v1-25', 'case-v1-1', 'case-v1-01-extra', 'case-v2-01', 'case-__proto__']){
      expect(starterMode(param)).toEqual({caseParam: param});
      expect(readStarterCase(lab, param)).toBeUndefined();
    }
    expect(readStarterCase({...lab, links: []}, 'case-v1-01')).toBeUndefined();
  });
});

describe('starter guide links', () => {
  it('keeps only the selected language and guide in a shared address', () => {
    const href = 'https://user:secret@example.test/editor/?lang=zh&lab=case-v1-18&draft=private#layout=4,2,gb300:0.3';
    for (const guide of ['first-checks', 'dual-uplink']){
      for (const lang of ['en', 'zh'] as const){
        const url = starterLabUrl(href, lang, guide);
        expect(url).toBe(`https://example.test/editor/?lang=${lang}&lab=${guide}`);
        expect(starterMode(new URL(url).searchParams.get('lab'))).toEqual({guide});
      }
    }
  });

  it('opens normal practice for incomplete or unsupported guide names', () => {
    for (const value of ['', 'first-checks-2', 'dual-uplink-quiz', 'dual-uplink ', 'guide', 'constructor']){
      expect(starterMode(value)).toBe('ready');
    }
  });
});
