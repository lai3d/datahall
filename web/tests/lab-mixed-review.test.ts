import {afterEach, expect, it} from 'vitest';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import type {LabLink} from '../src/lab-export.ts';
import {mixedProgress, recordPrediction, startMixed, type MixedSession} from '../src/lab-mixed.ts';
import {mixedDebrief} from '../src/lab-mixed-review.ts';

const target: LabLink = {
  kind: 'trunk',
  a: {node: 'private-leaf', iface: 'swp3', ip: '10.0.0.1/31'},
  b: {node: 'private-spine', iface: 'swp1', ip: '10.0.0.0/31'},
};
const href = 'https://private:secret@example.test/editor/?campaign=private&lab=case-v1-02#layout=private';
const summary = (session: MixedSession, complete = true) =>
  mixedDebrief(session, mixedProgress(session, {complete}))?.(href);
afterEach(() => setLang(DEFAULT_LANG));

it.each(['en', 'zh'])('copies only verified set results in order and keeps the original intact in %s', lang => {
  setLang(lang);
  const zh = lang === 'zh';
  const labels = zh ? ['去程路由缺失', '回程路由缺失', '脊交换机缺少邻居', '脊交换机缺少本地 AS 号']
    : ['Missing forward route', 'Missing return route', 'Missing neighbor on the spine', 'Missing local AS on the spine'];
  const verified = zh ? '验证通过' : 'Verified';
  const link = `https://example.test/editor/?lang=${lang}&lab=mixed`;
  let first = startMixed(target, () => 0.99);
  for (const [index, round] of first.rounds.entries()){
    first = recordPrediction({...first, index}, index === 0 ? 'missing-route' : index === 1 ? null : round.fault);
    expect(summary(first, false)).toBeUndefined();
    if (index < 3) expect(summary(first)).toBeUndefined();
  }
  const sections = summary(first)!.split('\n\n');
  expect(sections).toHaveLength(3);
  const [title, original, footer] = sections;
  expect(title).toContain(zh ? '四题混合排障' : 'Mixed practice');
  const [heading, accuracy, header, ...rows] = original.split('\n');
  expect(heading).toContain(zh ? '首轮' : 'Original set');
  expect(heading).toContain('4/4');
  expect(accuracy).toContain('67%');
  expect(accuracy).toContain(zh ? '未作答 1 题' : 'Skipped 1');
  expect(header).toContain(zh ? '首次判断' : 'First diagnosis');
  expect(rows).toEqual([
    [1, labels[1], labels[0], zh ? '错误' : 'Incorrect', verified],
    [2, '—', labels[1], zh ? '未作答' : 'Skipped', verified],
    [3, labels[2], labels[2], zh ? '正确' : 'Correct', verified],
    [4, labels[3], labels[3], zh ? '正确' : 'Correct', verified],
  ].map(fields => fields.join(' | ')));
  expect(footer).toContain(zh ? '随机开始新一组' : 'new random set');
  expect(footer.split('\n').at(-1)).toBe(link);

  let retry = mixedProgress(first, {complete: true}).retry!(() => 0);
  expect(summary(retry)).toBeUndefined();
  for (const [index, round] of retry.rounds.entries()){
    retry = recordPrediction({...retry, index}, round.fault);
    expect(summary(retry, false)).toBeUndefined();
  }
  const copied = summary(retry)!;
  const followUp = copied.split('\n\n')[2];
  expect(copied.split('\n\n')).toEqual([title, original, followUp, footer]);
  expect(followUp).toContain(zh ? '专项复练' : 'Follow-up');
  expect(followUp).toContain('2/2');
  expect(followUp).toContain('100%');
  expect(followUp).toContain(zh ? '未作答 0 题' : 'Skipped 0');
  expect(followUp.split('\n').slice(3)).toEqual([1, 0].map((n, i) =>
    [i + 1, labels[n], labels[n], zh ? '正确' : 'Correct', verified].join(' | ')));
  expect(copied).not.toMatch(/private|secret|campaign|layout|case-v1|swp|10\.0\.|nv set|nv config/);
  expect(summary(retry, false)).toBeUndefined();
  expect(summary(retry)).toBe(copied);
});

it.each(['en', 'zh'])('reports skipped counts without assigning zero accuracy in %s', lang => {
  setLang(lang);
  const first = {...startMixed(target), index: 3};
  const retry = mixedProgress(first, {complete: true}).retry!();
  const copied = summary({...retry, index: 3})!;
  expect(copied.split(lang === 'zh' ? '未作答 4 题' : 'Skipped 4')).toHaveLength(3);
  expect(copied).not.toMatch(/%|NaN|undefined/);
});
