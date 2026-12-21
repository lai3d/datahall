import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {guidePath} from '../tests/guide-links.ts';
import {layout, openApp, openMode} from './helpers.ts';

const sample = readFileSync(new URL('../src/helios-uranus.csv', import.meta.url), 'utf8');

for (const lang of ['en', 'zh']){
  test('size the same hall at the start and peak of an hour in ' + lang, async ({page}) => {
    const errors = await openApp(page, guidePath('workload-trace', lang));
    await openMode(page, 'design');
    const before = await layout(page);
    const trace = page.locator('#workTrace');
    const hour = page.locator('#traceHour');
    const extra = page.locator('#workComparison [data-metric=extra] td');
    const toggle = trace.locator('summary');
    await page.locator('#workloadPanel > summary').press('Enter');
    await toggle.press('Enter');
    await expect(trace.locator('#traceSource')).toContainText('SenseTime HeliosData');
    await expect(trace.locator('tbody td')).toHaveText(['36', '37', '4', '9', '0', '1']);
    await expect(hour).toHaveAttribute('aria-valuetext', '16:00');
    await hour.press('ArrowLeft');
    await expect(hour).toHaveValue('15');
    await expect(page.locator('#traceUseStart')).toContainText('33');
    await toggle.press('Enter');
    await toggle.press('Enter');
    await expect(hour).toHaveValue('15');
    await hour.press('ArrowRight');
    await page.locator('#traceUseStart').click();
    await expect(toggle).toBeFocused();
    await expect(page.locator('#workJobs')).toHaveValue('36');
    await expect(page.locator('#workSize')).toHaveValue('16');
    await expect(extra).toHaveText(['1', '0']);
    await page.locator('#workSplit').check();
    await page.locator('#workPreview').click();
    await expect(page.locator('#workProposal')).toContainText('1.24 MW');
    await toggle.press('Enter');
    expect(await trace.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await page.locator('#traceUsePeak').click();
    await expect(page.locator('#workProposal')).toHaveCount(0);
    await expect(page.locator('#workJobs')).toHaveValue('37');
    await expect(extra).toHaveText(['2', '1']);
    await page.locator('#workPreview').click();
    await expect(page.locator('#workProposal')).toContainText('1.41 MW');
    expect(await layout(page)).toEqual(before);
    expect(errors).toEqual([]);
  });
}

test('local CSV import stays separate from the draft, rejects invalid files and resets to the example', async ({page}) => {
  const errors = await openApp(page, '/?lang=en');
  await openMode(page, 'design');
  await page.locator('#workloadPanel > summary').click();
  const trace = page.locator('#workTrace');
  await trace.locator('summary').click();
  const download = page.waitForEvent('download');
  await trace.locator('a[download]').click();
  expect(readFileSync(await (await download).path(), 'utf8')).toBe(sample);

  const posts: string[] = [];
  page.on('request', r => { if (r.method() !== 'GET' || r.url().includes('private-counts')) posts.push(r.url()); });
  const saved = () => page.evaluate(() => [location.href, localStorage.getItem('dchall.v1')]);
  const before = await saved();
  const load = (text: string) => page.locator('#traceFile').setInputFiles({
    name: 'private-counts.csv', mimeType: 'text/csv', buffer: Buffer.from(text),
  });
  const readings = trace.locator('tbody td');
  await load(sample.replaceAll(',16,', ',8,'));
  await expect(trace.locator('#traceSource')).toContainText('Your local counts');
  await expect(readings).toHaveText(['36', '37', '0', '0', '0', '0']);
  await expect(page.locator('#workJobs')).toHaveValue('9');
  await expect(page.locator('#workSize')).toHaveValue('64');
  await page.locator('#workType').selectOption('gb300');
  await expect(readings).toHaveText(['36', '37', '24', '24', '24', '24']);
  await page.locator('#workType').selectOption('cm384');
  await expect(trace).toContainText('Choose a GPU rack');
  await expect(page.locator('#traceUsePeak')).toHaveCount(0);
  await page.locator('#workType').selectOption('gb200');
  await load(sample.replace('16:00,16,36,37', '16:00,16,36,35'));
  await expect(trace.getByRole('alert')).toContainText('line 18');
  await expect(readings).toHaveCount(0);
  await load('x'.repeat(16 * 1024 + 1));
  await expect(trace.getByRole('alert')).toContainText('16 KiB');
  await load(sample.replace(/,16,\d+,\d+/g, ',16,0,0'));
  await expect(page.locator('#traceUsePeak')).toBeDisabled();
  await expect(page.locator('#traceUseStart')).toBeDisabled();
  await page.locator('#traceReset').click();
  await expect(readings).toHaveText(['36', '37', '4', '9', '0', '1']);
  expect(await saved()).toEqual(before);
  expect(posts).toEqual([]);
  expect(errors).toEqual([]);
});
