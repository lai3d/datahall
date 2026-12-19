import {expect, it} from 'vitest';
import {browseHistory, editLine, EMPTY_INPUT, inputLine, recordCommand, unfinishedDevices} from '../src/lab-terminal.ts';

it('preserves the exact unfinished line while browsing and running a diagnostic', () => {
  const draft = '  nv set interface swp3 ';
  const typed = editLine(recordCommand(EMPTY_INPUT, 'hostname', 'shortcut'), draft);
  const recalled = browseHistory(typed, -1);
  const inspected = recordCommand(recalled, 'ping spine01', 'shortcut');
  expect(inputLine(inspected)).toBe('hostname');
  expect(inputLine(browseHistory(inspected, -1))).toBe('hostname');
  const restored = browseHistory(inspected, 1);
  expect(inputLine(restored)).toBe(draft);
  expect(inputLine(browseHistory(restored, -1))).toBe('ping spine01');
  expect(restored.history).toEqual(['hostname', 'ping spine01']);
  expect(inputLine(typed)).toBe(draft);
});

it('consumes submitted drafts and returns to the draft after rerunning an earlier command', () => {
  const typed = editLine(EMPTY_INPUT, ' hostname ');
  const submitted = recordCommand(typed, inputLine(typed), 'submit');
  expect(inputLine(submitted)).toBe('');
  expect(submitted.history).toEqual(['hostname']);
  const recalled = browseHistory(editLine(submitted, 'ping '), -1);
  expect(inputLine(recordCommand(recalled, inputLine(recalled), 'submit'))).toBe('ping ');
  const edited = editLine(recalled, 'help');
  expect(inputLine(browseHistory(edited, 1))).toBe('help');
  expect(edited.history).toEqual(['hostname']);
  expect(recordCommand(edited, '  ', 'submit').history).toEqual(['hostname']);
});

it('keeps the selected line stable when a shortcut pushes it out of the 50-command history', () => {
  let t = editLine(EMPTY_INPUT, 'draft');
  for (let i = 0; i < 50; i++) t = recordCommand(t, String(i), 'shortcut');
  for (let i = 0; i < 50; i++) t = browseHistory(t, -1);
  t = recordCommand(t, '50', 'shortcut');
  expect(t.history).toHaveLength(50);
  expect(t.history[0]).toBe('1');
  expect(inputLine(t)).toBe('0');
  for (let i = 0; i < 50; i++) t = browseHistory(t, 1);
  expect(inputLine(t)).toBe('draft');
  expect(inputLine(browseHistory(t, -1))).toBe('50');
});

it('lists each unfinished device once in topology order with only its name and state', () => {
  const inputs = {
    host: editLine(EMPTY_INPUT, 'private host command'),
    leaf: editLine(EMPTY_INPUT, 'private switch command'),
    idle: editLine(EMPTY_INPUT, '   '),
  };
  const pending = {spine: [], leaf: ['private settings']};
  expect(unfinishedDevices(['leaf', 'idle', 'spine', 'host'], inputs, pending)).toEqual([
    {name: 'leaf', draft: true, staged: true},
    {name: 'spine', draft: false, staged: true},
    {name: 'host', draft: true, staged: false},
  ]);
});

it('looks behind recalled history for a real draft and drops completed work', () => {
  const past = recordCommand(EMPTY_INPUT, 'hostname', 'shortcut');
  const recalled = browseHistory(past, -1);
  expect(unfinishedDevices(['leaf'], {leaf: recalled}, {})).toEqual([]);
  const leaf = browseHistory(editLine(past, 'nv show '), -1);
  expect(unfinishedDevices(['leaf'], {leaf}, {})).toEqual([{name: 'leaf', draft: true, staged: false}]);
  expect(unfinishedDevices(['leaf'], {leaf: editLine(leaf, '')}, {})).toEqual([]);
});
