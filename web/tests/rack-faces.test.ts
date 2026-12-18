// The 3D front is drawn from the same parts the details panel lists, so the counts must survive the layout
import {describe, expect, it} from 'vitest';
import {partsStack} from '../src/rack-faces.ts';
import {CATALOG} from '../src/catalog.ts';

const count = (stack: ReturnType<typeof partsStack>, kind: string) => stack.filter(([k]) => k === kind).reduce((n, [, , r = 1]) => n + r, 0);

describe('rack fronts from documented parts', () => {
  it.each(['gb200', 'gb300', 'vr200'])('%s keeps the management switches above the NVLink fabric', id => {
    const rack = CATALOG.find(t => t.id === id)!;
    const s = partsStack(rack.parts!);
    expect(s[0]).toEqual(['ports', 1, 2]);
    expect(count(s, 'compute')).toBe(18);
    expect(count(s, 'switch')).toBe(9);
    expect(count(s, 'psu')).toBe(id === 'vr200' ? 4 : 8);
    expect(s.map(([k]) => k).slice(1, 6)).toEqual(['psu', 'compute', 'switch', 'compute', 'psu']);
    for (const kind of ['compute', 'nvswitch']) expect(rack.parts!.find(p => p.kind === kind)!.u).toBe(1);
    if (id === 'vr200') expect(s.filter(([k]) => k === 'psu')).toEqual([['psu', 3, 2], ['psu', 3, 2]]);
  });

  it('Helios uses six scale-up switch trays and eight power shelves', () => {
    const s = partsStack(CATALOG.find(t => t.id === 'helios')!.parts!);
    expect(count(s, 'compute')).toBe(18);
    expect(count(s, 'switch')).toBe(6);
    expect(count(s, 'psu')).toBe(8);
  });

  it('every rack with parts draws one unit per documented unit', () => {
    for (const t of CATALOG.filter(t => t.parts)){
      const s = partsStack(t.parts!);
      const drawn = ['grill', 'ports', 'compute', 'switch', 'psu'].reduce((sum, kind) => sum + count(s, kind), 0);
      expect(drawn, t.id).toBe(t.parts!.reduce((n, p) => n + p.n, 0));
    }
  });

  it('fills the rest of the rack with blank panels', () => {
    for (const t of CATALOG.filter(t => t.parts)){
      const s = partsStack(t.parts!);
      expect(s.reduce((u, [, h, r = 1]) => u + h * r, 0), t.id).toBeGreaterThanOrEqual(44);
    }
  });
});
