import {afterEach, expect, it} from 'vitest';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import {starterMode, type PracticeMode} from '../src/lab-config.ts';
import {exerciseGroups} from '../src/lab-exercise-menu.tsx';

afterEach(() => setLang(DEFAULT_LANG));

// Adding a practice mode should require choosing its learning goal, even if the old links still work.
const groupByMode = {
  ready: 0, empty: 0,
  repair: 1, ecmp: 1, 'missing-peer': 1, 'missing-local-as': 1, 'disabled-uplink': 1,
  'as-mismatch': 1, 'missing-route': 1, 'forward-route': 1,
  challenge: 2, 'route-challenge': 2, 'peer-challenge': 2, mixed: 2,
  evpn: 3, 'evpn-l3': 3, roce: 3,
} satisfies Record<PracticeMode, number>;

it.each(['en', 'zh'])('lists every starter exercise once under its learning goal in %s', lang => {
  setLang(lang);
  const groups = exerciseGroups(true, true, true);
  expect(groups.map(g => g.name)).toEqual(lang === 'zh'
    ? ['基础配置', '引导排障', '盲测与混合练习', 'EVPN 与 RoCE']
    : ['Configuration basics', 'Guided troubleshooting', 'Blind and mixed challenges', 'EVPN and RoCE']);
  const modes = groups.flatMap(g => g.options.map(([mode]) => mode));
  expect(modes.sort()).toEqual(Object.keys(groupByMode).sort());
  groups.forEach(({options, description}, index) => {
    expect(description.length).toBeGreaterThan(0);
    for (const [mode, label] of options){
      expect(groupByMode[mode]).toBe(index);
      expect(starterMode(mode)).toBe(mode);
      expect(label.length).toBeGreaterThan(0);
    }
  });
});

it.each([true, false])('omits unavailable challenges and guidance with a host pair present = %s', hosts => {
  const groups = exerciseGroups(false, hosts);
  expect(groups).toHaveLength(2);
  expect(groups.flatMap(g => g.options.map(([mode]) => mode))).toEqual(
    hosts ? ['ready', 'empty', 'evpn', 'evpn-l3', 'roce'] : ['ready', 'empty', 'roce']);
  expect(groups.some(g => g.name.includes('EVPN'))).toBe(hosts);
  expect(groups.some(g => g.description.includes('EVPN'))).toBe(hosts);
});

it('keeps the ECMP exercise on the starter even when a custom hall has uplinks', () => {
  expect(exerciseGroups(true, true).flatMap(g => g.options.map(([mode]) => mode))).not.toContain('ecmp');
});
