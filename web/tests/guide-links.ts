import {readFileSync} from 'node:fs';

// Read the published examples directly. The browser runs on the local test
// server and only receives a relative path, never a destination from Markdown.
export function guideLayouts(guide: string, lang: string): string[]{
  const source = readFileSync(new URL('../../docs/' + guide + '.md', import.meta.url), 'utf8');
  const links = source.matchAll(/\]\(https:\/\/datahall\.qfc\.network\/\?lang=(en|zh)(#layout=[^)\s]+)\)/g);
  return Array.from(links).filter(m => m[1] === lang).map(m => m[2]);
}

export function guidePath(guide: string, lang: string, index = 0){
  const hash = guideLayouts(guide, lang)[index];
  if (!hash) throw new Error('Missing ' + lang + ' layout ' + (index + 1) + ' in docs/' + guide + '.md');
  return '/?lang=' + lang + hash;
}
