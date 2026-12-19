// One input per device, kept only for the lifetime of the current exercise.
export interface TerminalInput {
  draft: string;
  history: readonly string[];
  // Browse a snapshot so a diagnostic shortcut cannot move the cursor or displace the draft.
  recall?: {lines: readonly string[]; index: number};
}

export const EMPTY_INPUT: TerminalInput = {draft: '', history: []};

export function inputLine({draft, recall}: TerminalInput): string{
  return recall ? recall.lines[recall.index]! : draft;
}

export function editLine({history}: TerminalInput, draft: string): TerminalInput{
  return {history, draft};
}

export function browseHistory(input: TerminalInput, direction: -1 | 1): TerminalInput{
  const {lines, index} = input.recall ?? {lines: input.history, index: input.history.length};
  const next = index + direction;
  if (next < 0 || next > lines.length) return input;
  if (next === lines.length) return editLine(input, input.draft);
  return {...input, recall: {lines, index: next}};
}

export function recordCommand(input: TerminalInput, line: string, source: 'submit' | 'shortcut'): TerminalInput{
  const command = line.trim();
  const history = command ? [...input.history, command].slice(-50) : input.history;
  if (source === 'shortcut') return {...input, history};
  // Enter consumes the displayed line. A recalled command leaves the unfinished draft intact.
  return {history, draft: input.recall ? input.draft : ''};
}

// Use topology order so the controls stay in place as edits change. Only expose
// device names and flags, never the commands or the history entry on display.
export function unfinishedDevices(names: readonly string[], inputs: Record<string, TerminalInput>, pending: Record<string, string[]>){
  return names.map(name => ({
    name, draft: !!inputs[name]?.draft.trim(), staged: Object.hasOwn(pending, name),
  })).filter(device => device.draft || device.staged);
}
