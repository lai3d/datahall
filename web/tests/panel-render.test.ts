import {afterEach, expect, it, vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ReactNode} from 'react';
import {mountUI} from '../src/ui.tsx';
import {state} from '../src/state.ts';
import {PRESETS} from '../src/layout.ts';
import {toItems} from '../src/edit.ts';
import {keyOf} from '../src/grid.ts';
import {singlePointsOfFailure} from '../src/redundancy.ts';
import {trialCatalog, trialReading} from '../src/equipment-trial.ts';
import {summarize} from '../src/designs.ts';

vi.mock('../src/redundancy.ts', {spy: true});
vi.mock('../src/equipment-trial.ts', {spy: true});
vi.mock('../src/designs.ts', {spy: true});
// Render each tab from scratch without a browser or a WebGL context. Each pass
// has a fresh React hook cache, just like an independent first render.
vi.mock('../src/store.ts', () => ({useStateVersion: () => 1}));
vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(), createPortal: (node: ReactNode) => node,
}));
vi.mock('react-dom/client', () => ({createRoot: () => ({render: renderToStaticMarkup})}));

afterEach(() => vi.unstubAllGlobals());

it('counts panel work for the same GB200 hall and Rubin pin', () => {
  vi.stubGlobal('localStorage', {length: 0});
  state.ui.scene = 'ready';
  state.ui.pinned = {layout: PRESETS.rubin, at: '', from: 'pin'};
  for (const it of toItems(PRESETS.gb200.list)) state.items.set(keyOf(it.x, it.z), {...it, mesh: null!});
  // [mode, failure sweeps, summaries]. Design reuses Drill's GB200 sweep.
  for (const [mode, sweeps, summaries] of [
    ['learn', 0, 0], ['drill', 1, 0], ['design', 1, 2],
    ['learn', 0, 0], ['design', 0, 0], ['drill', 0, 0],
  ] as const){
    state.ui.mode = mode;
    vi.clearAllMocks();
    mountUI({} as Parameters<typeof mountUI>[0], null!, null!);
    expect(singlePointsOfFailure, mode).toHaveBeenCalledTimes(sweeps);
    expect(summarize, mode).toHaveBeenCalledTimes(summaries);
    expect(trialCatalog, mode).not.toHaveBeenCalled();
    expect(trialReading, mode).not.toHaveBeenCalled();
  }
  // A price change updates both costs without invalidating either failure sweep.
  state.ui.mode = 'design';
  state.energy = {...state.energy, price: .2};
  vi.clearAllMocks();
  mountUI({} as Parameters<typeof mountUI>[0], null!, null!);
  expect(singlePointsOfFailure).not.toHaveBeenCalled();
  expect(summarize).toHaveBeenCalledTimes(2);
});
