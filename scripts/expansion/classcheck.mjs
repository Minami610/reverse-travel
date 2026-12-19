// 除外クラスの候補が、公開中の県（と指定した県）のスポットに何件当たるかを見る
// 使い方: node classcheck.mjs Q1,Q2,... [見る県=公開中のすべて]
import fs from 'fs';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const ROOT = R + 'data/derived/pref/';
const PUBLISHED = JSON.parse(fs.readFileSync(R + 'config/published-prefectures.json', 'utf-8')).published;
const UA = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const classes = process.argv[2].split(',');
const prefs = process.argv[3] ? process.argv[3].split(',') : PUBLISHED;
const spots = new Map();
for (const c of prefs) { const j = JSON.parse(fs.readFileSync(ROOT + c + '/spots-by-station.json', 'utf-8')); j.spotsIndex.forEach((q, i) => spots.set(q, `${c} ${j.spots[i].name}`)); }
const qids = [...spots.keys()];
async function sparql(q) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) });
      if (r.ok) return (await r.json()).results.bindings;
    } catch {}
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('sparql fail');
}
const values = classes.map((c) => 'wd:' + c).join(' ');
const hits = [];
for (let i = 0; i < qids.length; i += 400) {
  const chunk = qids.slice(i, i + 400).map((q) => 'wd:' + q).join(' ');
  const rows = await sparql(`SELECT DISTINCT ?item ?cls WHERE { VALUES ?item { ${chunk} } VALUES ?cls { ${values} } ?item wdt:P31/wdt:P279* ?cls . }`);
  for (const r of rows) hits.push([r.cls.value.split('/').pop(), r.item.value.split('/').pop()]);
}
for (const c of classes) {
  const h = hits.filter(([cls]) => cls === c);
  console.log(`${c}: ${h.length}件${h.length ? '  ' + h.map(([, q]) => `${q}(${spots.get(q)})`).join('、') : ''}`);
}
