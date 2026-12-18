import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {inject, pageview} from '@vercel/analytics';
import {hasShareLink, initialPath, initAnalytics, reportedUrl, reportScenarioDone, reportShare,
  reportTutorialDone, reportVisit, sharePath} from '../src/analytics.ts';

vi.mock('@vercel/analytics', () => ({inject: vi.fn(), pageview: vi.fn()}));

describe('analytics URLs', () => {
  it('detects the layout key for the tutorial offer independently of analytics', () => {
    expect(hasShareLink('#layout=1,2,gb200:4.3')).toBe(true);
    expect(hasShareLink('layout=3,5,vr200:0.3,@2:0.3')).toBe(true);
    expect(hasShareLink('')).toBe(false);
    expect(hasShareLink('#other=1')).toBe(false);
  });

  it('strips queries and fragments from ordinary visits and all virtual pages', () => {
    for (const path of ['', 'shared', 'share-copy', 'reload', 'tutorial-done', 'scenario-powerOn-done', 'scenario-sameFeed-done']){
      const base = 'https://datahall.qfc.network/' + path;
      expect(reportedUrl(base + '?lang=zh&budget=123#layout=3,2,gb200:4.3,@2:4.3')).toBe(base);
    }
  });

  it('preserves the deployment directory, with or without a trailing slash or index.html', () => {
    for (const suffix of ['', '/', '/index.html']){
      expect(sharePath('/tools/datahall' + suffix, 'shared')).toBe('/tools/datahall/shared');
      expect(sharePath('/tools/datahall' + suffix, 'share-copy')).toBe('/tools/datahall/share-copy');
      expect(sharePath('/tools/datahall' + suffix, 'reload')).toBe('/tools/datahall/reload');
    }
    expect(sharePath('/index.html', 'shared')).toBe('/shared');
    expect(sharePath('/myindex.html', 'shared')).toBe('/myindex.html/shared');
  });

  it('only attributes new previews to shared and classifies reloads separately', () => {
    expect(initialPath('/', 'navigate', true)).toBe('/shared');
    expect(initialPath('/', 'navigate', false)).toBe('/');
    expect(initialPath('/', 'back_forward', true)).toBe('/');
    expect(initialPath('/', 'reload', true)).toBe('/reload');
    expect(initialPath('/', 'reload', false)).toBe('/reload');
    expect(initialPath('/', undefined, false)).toBe('/');
  });
});

describe('Vercel integration', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    vi.stubGlobal('location', new URL('https://example.com/?budget=123#layout=1,5,gb300:0.1'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('opts out of automatic views and cleans the SDK URL even after the editor adds a hash', () => {
    initAnalytics();
    expect(inject).toHaveBeenCalledOnce();
    const options = vi.mocked(inject).mock.calls[0][0]!;
    expect(options.disableAutoTrack).toBe(true);
    const event = {type: 'pageview' as const, url: location.href};
    expect(options.beforeSend!(event)).toEqual({type: 'pageview', url: 'https://example.com/'});
    expect(pageview).not.toHaveBeenCalled();
  });

  it('reports only paths and never relabels a later milestone as the initial share', () => {
    reportVisit(true);
    reportShare('share-copy');
    reportTutorialDone();
    reportScenarioDone('sameFeed');
    reportShare('shared');
    expect(vi.mocked(pageview).mock.calls).toEqual([
      [{path: '/shared'}], [{path: '/share-copy'}], [{path: '/tutorial-done'}],
      [{path: '/scenario-sameFeed-done'}], [{path: '/shared'}],
    ]);
  });

  it('uses legacy navigation timing on older browsers and tolerates inaccessible timing', () => {
    vi.stubGlobal('performance', {navigation: {type: 1}});
    reportVisit(true);
    vi.stubGlobal('performance', {navigation: {type: 2}});
    reportVisit(true);
    vi.stubGlobal('performance', {getEntriesByType(){ throw new Error('restricted'); }});
    reportVisit(false);
    expect(vi.mocked(pageview).mock.calls).toEqual([[{path: '/reload'}], [{path: '/'}], [{path: '/'}]]);
  });

  it('leaves analytics scripts out of development and browser tests', () => {
    vi.stubEnv('MODE', 'e2e');
    initAnalytics();
    vi.stubEnv('MODE', 'development');
    vi.stubEnv('DEV', true);
    initAnalytics();
    reportVisit(true);
    reportShare('share-copy');
    expect(inject).not.toHaveBeenCalled();
    expect(pageview).not.toHaveBeenCalled();
  });

  it('keeps failed analytics calls out of the editor and clipboard error paths', () => {
    const fail = () => { throw new Error('blocked'); };
    vi.mocked(inject).mockImplementationOnce(fail);
    vi.mocked(pageview).mockImplementationOnce(fail);
    expect(initAnalytics).not.toThrow();
    expect(() => reportShare('share-copy')).not.toThrow();
  });
});
