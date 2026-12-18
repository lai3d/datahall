// Use fixed virtual pages for milestones. Only production builds load Vercel's
// script. The browser tests can supply a local pageview spy without any network.
import {inject, pageview} from '@vercel/analytics';
import type {ScenarioId} from './scenarios.ts';
import {LINK_KEY} from './share-link.ts';

// The tutorial offer needs to know whether a link is present before scene boot.
// Analytics waits for an actual nonempty preview, not just this key.
export const hasShareLink = (hash: string): boolean => new URLSearchParams(hash.replace(/^#/, '')).has(LINK_KEY);

export function reportedUrl(url: string): string{
  const u = new URL(url);
  u.hash = '';
  u.search = '';
  return u.toString();
}

type SharePage = 'shared' | 'share-copy' | 'reload';
export function sharePath(pathname: string, page: SharePage): string{
  return pathname.replace(/\/(index\.html)?$/, '') + '/' + page;
}

// Navigation Timing describes the initial document request only. Later hash
// changes can open a fresh link even when this document began as a reload.
export function initialPath(pathname: string, navigation: PerformanceNavigationTiming['type'] | undefined, opened: boolean): string{
  if (navigation === 'reload') return sharePath(pathname, 'reload');
  if (opened && navigation !== 'back_forward') return sharePath(pathname, 'shared');
  return pathname;
}

function send(path: string){
  if (import.meta.env.DEV) return;
  // A blocked or broken tracker must not interrupt copying, editing or boot.
  try { pageview({path}); } catch {}
}

function navigationType(): PerformanceNavigationTiming['type'] | undefined{
  try {
    const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type) return nav.type;
    const legacy = performance.navigation?.type;
    if (legacy === 1) return 'reload';
    if (legacy === 2) return 'back_forward';
  } catch { /* Navigation timing can be unavailable in restricted frames. */ }
}

export function reportVisit(opened: boolean): void{
  send(initialPath(location.pathname, navigationType(), opened));
}

export function reportShare(page: 'shared' | 'share-copy'): void{
  send(sharePath(location.pathname, page));
}

export function reportTutorialDone(): void{
  send('/tutorial-done');
}

export function reportScenarioDone(id: ScenarioId): void{
  send(`/scenario-${id}-done`);
}

export function initAnalytics(): void{
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') return;
  try {
    // Send exactly one document view ourselves. Auto tracking would also
    // count history traversal and race the editor's first replaceState.
    inject({mode: 'production', disableAutoTrack: true,
      beforeSend: event => ({...event, url: reportedUrl(event.url)})});
  } catch {}
}
