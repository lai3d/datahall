// Record the real first visit against a local e2e build. Advancing the browser clock one
// frame at a time keeps the WebGL motion independent of software rendering speed in CI.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {chromium} from '@playwright/test';
import {preview} from 'vite';

const fps = 15;
mkdirSync('build', {recursive: true});
const frames = mkdtempSync('build/demo-');
const server = await preview({build: {outDir: 'dist-e2e'}, preview: {host: '127.0.0.1', port: 4180}});
try {
  const browser = await chromium.launch({args: ['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 800}, colorScheme: 'dark'});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
    await page.goto(server.resolvedUrls!.local[0] + '?lang=en&frame');
    await page.waitForFunction(() => !!window.__datahall);
    await page.locator('#tutorialDismiss').click();
    await page.addStyleTag({content: `
      body {padding-top:80px}
      #demoTitle {position:fixed; inset:0 0 auto; height:80px; background:#0d1318; display:flex;
        align-items:center; gap:28px; padding:0 26px; border-bottom:1px solid var(--line); font-size:30px}
      #demoTitle b {color:var(--ok); font-size:20px; letter-spacing:2px}
      #demoTitle span {margin-left:auto; font-size:21px; color:var(--coolant)}
      [data-demo] {outline:3px solid var(--coolant) !important; outline-offset:4px}
    `});
    await page.evaluate(async () => {
      const header = document.createElement('header');
      header.id = 'demoTitle';
      header.innerHTML = '<b></b><strong></strong><span>datahall.qfc.network</span>';
      document.body.append(header);
      await document.fonts.ready;
    });
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    let index = 0;
    async function scene(step: string, title: string, target: string, seconds: number, animate = false){
      // Keep the capacity gauges in view when the repair replaces four issues with one result.
      if (index > 0) await page.locator('#gauges').evaluate(el => el.previousElementSibling!.scrollIntoView({block: 'start'}));
      await page.evaluate(({step, title, target}) => {
        document.querySelector('#demoTitle b')!.textContent = step;
        document.querySelector('#demoTitle strong')!.textContent = title;
        document.querySelector('[data-demo]')?.removeAttribute('data-demo');
        if (target) document.querySelector(target)!.setAttribute('data-demo', '');
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }, {step, title, target});
      if (target){
        const box = await page.locator(target).boundingBox();
        assert.ok(box && box.y >= 80 && box.y + box.height <= 800, target + ' must be in frame');
      }
      console.log(step, title);
      let frame: Buffer | undefined;
      for (let i = 0; i < seconds * fps; i++){
        if (animate && i < 3 * fps){
          const t = i / (3 * fps - 1);
          await page.mouse.move(200 + 75 * (1 - Math.cos(Math.PI * t)), 260);
        }
        await page.clock.fastForward(Math.round((index + 1) * 1000 / fps) - Math.round(index * 1000 / fps));
        if (!frame || animate || i < fps) frame = await page.screenshot();
        writeFileSync(`${frames}/${index++}.png`, frame);
      }
    }
    const status = page.locator('#verdictStatus');
    assert.equal(await status.textContent(), 'Cannot power on: 4 problems');
    await scene('01 / 04', 'Eight GB200 racks. Why is the hall still dark?', '#verdictFix', 3);
    await page.locator('#verdictFix').press('Enter');
    await page.clock.fastForward(40);
    await scene('02 / 04', 'Add power distribution, cooling and network ports.', '#repairApply', 4);
    await page.locator('#repairApply').press('Enter');
    assert.equal(await status.textContent(), 'All checks pass');
    await scene('03 / 04', 'All checks pass. Switch on the hall.', '#stagePower', 3);
    await page.locator('#stagePower').press('Enter');
    assert.equal(await status.textContent(), 'Powered on');
    await page.mouse.move(200, 260);
    await page.mouse.down({button: 'right'});
    await scene('04 / 04', 'Follow the supply links as the racks light up.', '', 5, true);
    await page.mouse.up({button: 'right'});
    assert.ok(await page.evaluate(() => window.__datahall!.flowDots() > 0));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  const input = ['-v', 'error', '-y', '-framerate', String(fps), '-i', frames + '/%d.png'];
  execFileSync('ffmpeg', [...input, '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'build/datahall.mp4']);
  execFileSync('ffmpeg', [...input, '-filter_complex',
    'fps=10,scale=960:-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=3',
    '-loop', '0', 'build/datahall.gif']);
} finally {
  await server.close();
  rmSync(frames, {recursive: true, force: true});
}
