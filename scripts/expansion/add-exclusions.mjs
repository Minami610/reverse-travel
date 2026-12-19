// config/spot-config.json の個別除外（individual_exclusions.qids）の終わりに、1行1件の形で書き足す（【82】）。
// すでにある QID は足さない。足したあと JSON として読めるかを確かめる。
// 使い方: node scripts/expansion/add-exclusions.mjs <追加するもの.json>
//   追加するもの.json は [{ "qid": "Q…", "name": "…", "reason": "…" }, …]
import fs from 'fs';
import { fileURLToPath } from 'url';

const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const CONFIG = R + 'config/spot-config.json';
const items = JSON.parse(fs.readFileSync(process.argv[2], 'utf-8'));
const text = fs.readFileSync(CONFIG, 'utf-8');
const cfg = JSON.parse(text);
const have = new Set(cfg.individual_exclusions.qids.map((x) => x.qid));
const add = items.filter((x) => /^Q\d+$/.test(x.qid) && !have.has(x.qid));
if (add.length === 0) { console.log('足すものはありません'); process.exit(0); }

// individual_exclusions の qids 配列の閉じ括弧を探す
const start = text.indexOf('"individual_exclusions"');
const qidsAt = text.indexOf('"qids"', start);
const open = text.indexOf('[', qidsAt);
let depth = 0; let close = -1;
for (let i = open; i < text.length; i++) {
  if (text[i] === '[') depth++;
  else if (text[i] === ']') { depth--; if (depth === 0) { close = i; break; } }
}
if (close < 0) throw new Error('individual_exclusions.qids の終わりが見つかりません');
const eol = text.includes('\r\n') ? '\r\n' : '\n';
const before = text.slice(0, close).replace(/\s*$/, '');
const lines = add.map((x) => `      ${JSON.stringify({ qid: x.qid, name: x.name, reason: x.reason }).replace(/^\{/, '{ ').replace(/\}$/, ' }').replace(/","/g, '", "').replace(/":"/g, '": "')}`);
const out = `${before},${eol}${lines.join(`,${eol}`)}${eol}    ${text.slice(close)}`;
const parsed = JSON.parse(out);
if (parsed.individual_exclusions.qids.length !== cfg.individual_exclusions.qids.length + add.length) throw new Error('件数が合いません');
fs.writeFileSync(CONFIG, out);
console.log(`個別除外に ${add.length}件を足しました（${add.map((x) => `${x.qid} ${x.name}`).join('、')}）`);
