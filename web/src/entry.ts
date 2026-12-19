// Choose the view before starting the editor, its storage or its analytics.
import {htmlLang, setLang, tr} from './i18n.ts';
import {$} from './dom.ts';

const stage = $('#stage');
const embedded = document.documentElement.hasAttribute('data-embed');
if (embedded){
  $('#panel').remove();
  setLang(new URLSearchParams(location.search).get('lang') ?? '');
  document.documentElement.lang = htmlLang();
  document.title = tr('embedTitle');
  stage.setAttribute('role', 'main');
  stage.setAttribute('aria-label', tr('embedTitle'));
  stage.textContent = tr('sceneLoading');
}

let failure: 'sceneLoadFailed' | 'sceneInitFailed' = 'sceneLoadFailed';
async function start(){
  if (!embedded) return import('./main.ts');
  const {mountEmbed} = await import('./embed.ts');
  failure = 'sceneInitFailed';
  stage.textContent = '';
  mountEmbed(stage);
}

void start().catch(error => {
  console.warn('Data Hall startup failed', error);
  stage.setAttribute('role', 'alert');
  stage.textContent = tr(failure);
});
