// 公開URLを PC 1440・スマホ390 で開き、駅と予算ごとに検索して、見出し・数・カード、コンソールの赤い表示・失敗した読み込みを出す（【81】）
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const require = createRequire(R + 'package.json');
const { chromium } = require('playwright');
const PAGE_URL = 'https://minami610.github.io/reverse-travel/?t=' + Date.now();
// 使い方: node scripts/expansion/pubcheck.mjs <駅名:予算,駅名:予算,...> <撮影の保存先（data/screenshots/の下の名前）>
const CASES = process.argv[2].split(',').map((x) => { const [st, b] = x.split(':'); return [st, Number(b)]; });
const OUT = R + 'data/screenshots/' + process.argv[3] + '/';
require('fs').mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const VPS = { pc: { viewport: { width: 1440, height: 900 } }, sp: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
for (const [vl, opt] of Object.entries(VPS)) {
  const ctx = await b.newContext(opt); const page = await ctx.newPage();
  const errs = []; const failed = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url().slice(0, 110)); });
  await page.goto(PAGE_URL, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('departure-input')?.placeholder === '駅名を入力...', null, { timeout: 120000 });
  for (const [st, bud] of CASES) {
    if (!(await page.isVisible('#departure-input'))) { await page.click('#search-summary-toggle').catch(() => {}); await page.waitForTimeout(500); }
    await page.fill('#departure-input', st);
    await page.locator('.suggestion-item', { hasText: st }).first().click();
    await page.evaluate((v) => { const el = document.getElementById('budget-slider'); el.value = v; el.dispatchEvent(new Event('input')); }, bud);
    await page.click('#search-btn');
    await page.waitForSelector('.spot-card, .no-results', { timeout: 120000, state: 'attached' });
    await page.waitForTimeout(4000);
    const info = await page.evaluate(() => ({ head: document.getElementById('results-band-heading')?.textContent.trim().replace(/\s+/g, ' '), count: (document.getElementById('results-map-count') || document.querySelector('.results-head-count'))?.textContent.trim(), cards: document.querySelectorAll('.spot-card').length }));
    console.log(vl, st, bud, JSON.stringify(info));
    await page.screenshot({ path: `${OUT}${vl}-${st}-${bud}.png` });
  }
  console.log(vl, 'console errors', errs.length, JSON.stringify(errs.slice(0, 6)));
  console.log(vl, 'failed', failed.length, JSON.stringify(failed.filter((f) => !/dem_png/.test(f)).slice(0, 6)), 'dem404', failed.filter((f) => /dem_png/.test(f)).length);
  await ctx.close();
}
await b.close();
