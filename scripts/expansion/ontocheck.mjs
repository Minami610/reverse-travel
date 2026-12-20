// 作り終えた県のスポットが、今のWikidataの分類で「除外に当たり守護に当たらない」か（次の作り直しで消えるもの）を調べる
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const UA = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const cfg = JSON.parse(fs.readFileSync(R + 'config/spot-config.json', 'utf-8'));
const qidsOf = (v) => { const out = new Set(); const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (typeof x.qid === 'string') out.add(x.qid); Object.entries(x).forEach(([k, y]) => { if (!/note/i.test(k)) walk(y); }); } else if (typeof x === 'string' && /^Q\d+$/.test(x)) out.add(x); }; walk(v); return out; };
const EX = qidsOf(cfg.excluded_classes), PR = qidsOf(cfg.protected_classes), OV = qidsOf(cfg.individual_overrides);
const prefs = process.argv[2].split(',');
const spots = new Map();
for (const c of prefs) { const j = JSON.parse(fs.readFileSync(R + `data/derived/pref/${c}/spots-by-station.json`, 'utf-8')); j.spotsIndex.forEach((q, i) => { if (!spots.has(q)) spots.set(q, `${c} ${j.spots[i].name}`); }); }
async function sparql(q) { for (let i = 0; i < 5; i++) { try { const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) }); if (r.ok) return (await r.json()).results.bindings; } catch {} await new Promise((r) => setTimeout(r, 8000)); } throw new Error('sparql'); }
const qids = [...spots.keys()]; const cls = new Map();
for (let i = 0; i < qids.length; i += 300) {
  const rows = await sparql(`SELECT DISTINCT ?item ?c WHERE { VALUES ?item { ${qids.slice(i, i + 300).map((q) => 'wd:' + q).join(' ')} } ?item wdt:P31/wdt:P279* ?c . }`);
  for (const r of rows) { const q = r.item.value.split('/').pop(); if (!cls.has(q)) cls.set(q, new Set()); cls.get(q).add(r.c.value.split('/').pop()); }
}
let bad = [];
for (const q of qids) { const s = cls.get(q) || new Set(); const ex = [...s].filter((c) => EX.has(c)); const pr = [...s].filter((c) => PR.has(c)); if (ex.length && !pr.length && !OV.has(q)) bad.push(`${q} ${spots.get(q)} 除外:${ex.join(',')}`); }
console.log(`スポット ${qids.length}件のうち、今の分類で除外に当たり守護・許可に当たらないもの ${bad.length}件`);
console.log(bad.join('\n'));
