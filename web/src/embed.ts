// Read-only article view. Only the fragment supplies a layout, never the editor draft.
import {CAT} from './catalog.ts';
import {initControls} from './controls.ts';
import {GRID} from './grid.ts';
import {tr} from './i18n.ts';
import {PRESETS} from './layout.ts';
import {hallModel} from './model.ts';
import * as view from './scene.ts';
import {decodeLayout} from './share-link.ts';
import {fmt} from './sim.ts';
import {frameFor} from './viz.ts';

export function mountEmbed(stage: HTMLElement){
  // Measure only the space above the caption, including when it wraps on resize.
  const viewport = document.createElement('div');
  viewport.id = 'embedViewport';
  stage.append(viewport);
  const canvas = view.initScene(viewport);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', tr('embedControls'));
  canvas.setAttribute('aria-describedby', 'embedCaption');
  const controls = initControls(canvas, view.camera);
  const caption = document.createElement('p');
  caption.id = 'embedCaption';
  caption.setAttribute('role', 'status');
  stage.append(caption);

  function sync(){
    const model = hallModel();
    view.setAlerts(model.alerts);
    view.setLoads(model.loads);
    return model;
  }
  function show(){
    const link = decodeLayout(location.hash, CAT, GRID);
    view.replaceLayout(link ?? PRESETS.gb200);
    view.rebuildLinks();
    const {all, totals} = sync();
    controls.frame(frameFor(all, GRID), true);
    caption.textContent = link?.warnings.length ? tr(all.length ? 'embedPartial' : 'embedInvalid')
      : !all.length ? tr('embedEmpty')
      : tr('embedCaption', {n: all.length, gpus: totals.gpus, load: fmt(totals.it)});
  }
  show();
  view.startLoop();
  window.addEventListener('hashchange', show);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    view.retheme();
    sync();
  });
}
