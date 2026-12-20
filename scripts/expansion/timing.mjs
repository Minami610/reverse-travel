// 初回の検索の時間（Slow 4G、gzipで配る確認用サーバー）。【81】
// 使い方: node scripts/expansion/timing.mjs（スマホの幅は VP=sp） <docsDir> <駅名,駅名,...> [回数] [予算]
import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const require = createRequire(R + 'package.json');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2]);
const stations = process.argv[3].split(',');
const runs = Number(process.argv[4] || 3);
const budget = String(process.argv[5] || 800);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.pbf': 'application/x-protobuf' };
const gzCache = new Map();
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(file);
  const type = TYPES[ext] || 'application/octet-stream';
  if (/(gzip)/.test(req.headers['accept-encoding'] || '') && ['.html', '.js', '.json', '.css', '.svg'].includes(ext)) {
    let gz = gzCache.get(file);
    if (!gz) { gz = zlib.gzipSync(fs.readFileSync(file), { level: 6 }); gzCache.set(file, gz); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
    res.end(gz);
  } else {
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(file));
  }
});
await new Promise((r) => server.listen(8099, '127.0.0.1', r));

const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const out = {};
for (const st of stations) {
  out[st] = [];
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext(process.env.VP === 'sp' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    // Chrome DevTools の「Slow 4G」と同じ値
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1000 * 1000 / 8) * 0.9, uploadThroughput: (750 * 1000 / 8) * 0.9 });
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength || 0; });
    const t0 = Date.now();
    await page.goto('http://127.0.0.1:8099/', { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => document.getElementById('departure-input')?.placeholder === '駅名を入力...', null, { timeout: 180000 });
    const tIndex = Date.now() - t0;
    await page.fill('#departure-input', st);
    await page.waitForSelector('.suggestion-item', { timeout: 30000 });
    await page.locator('.suggestion-item', { hasText: st }).first().click();
    await page.evaluate((v) => { const el = document.getElementById('budget-slider'); el.value = v; el.dispatchEvent(new Event('input')); }, budget);
    const bytesBefore = bytes;
    const t1 = Date.now();
    await page.click('#search-btn');
    await page.waitForSelector('.spot-card, .no-results', { timeout: 300000, state: 'attached' });
    const tSearch = Date.now() - t1;
    const searchBytes = bytes - bytesBefore;
    out[st].push({ tIndex, tSearch, searchMB: +(searchBytes / 1e6).toFixed(2) });
    console.log(st, i, `起動→駅一覧 ${tIndex}ms`, `検索→結果 ${tSearch}ms`, `検索中の転送 ${(searchBytes / 1e6).toFixed(2)}MB`);
    await ctx.close();
  }
  const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`== ${st} 中央値: 駅一覧 ${med(out[st].map((x) => x.tIndex))}ms / 検索 ${med(out[st].map((x) => x.tSearch))}ms`);
}
await browser.close();
server.close();
