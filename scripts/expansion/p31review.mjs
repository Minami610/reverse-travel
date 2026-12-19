// 新しい県のスポットのP31（分類）を、公開中の県（config/published-prefectures.json）に出てこないものだけ並べる（【81】のレビュー用）
// 使い方: node p31review.mjs <新しい県,...> [キャッシュjson]
import fs from 'fs';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const ROOT = R + 'data/derived/pref/';
const PUBLISHED = JSON.parse(fs.readFileSync(R + 'config/published-prefectures.json', 'utf-8')).published;
const UA = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const newPrefs = process.argv[2].split(',');
const cachePath = process.argv[3] || 'p31cache.json';
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf-8')) : { p31: {}, labels: {} };
const load = (c) => { const j = JSON.parse(fs.readFileSync(ROOT + c + '/spots-by-station.json', 'utf-8')); return j.spotsIndex.map((q, i) => ({ qid: q, name: j.spots[i].name, desc: j.spots[i].description || '', sitelinks: j.spots[i].sitelinks, muni: j.spots[i].municipality })); };
async function api(params) {
  const url = 'https://www.wikidata.org/w/api.php?format=json&' + new URLSearchParams(params);
  for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (r.ok) return await r.json(); } catch {} await new Promise((r) => setTimeout(r, 3000)); }
  throw new Error('api fail');
}
async function fillP31(qids) {
  const todo = qids.filter((q) => cache.p31[q] === undefined);
  for (let i = 0; i < todo.length; i += 50) {
    const j = await api({ action: 'wbgetentities', ids: todo.slice(i, i + 50).join('|'), props: 'claims' });
    for (const [q, e] of Object.entries(j.entities || {})) cache.p31[q] = ((e.claims || {}).P31 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
  }
}
async function fillLabels(ids) {
  const todo = ids.filter((q) => cache.labels[q] === undefined);
  for (let i = 0; i < todo.length; i += 50) {
    const j = await api({ action: 'wbgetentities', ids: todo.slice(i, i + 50).join('|'), props: 'labels', languages: 'ja|en' });
    for (const [q, e] of Object.entries(j.entities || {})) cache.labels[q] = e.labels?.ja?.value || e.labels?.en?.value || q;
  }
}
const oldSpots = PUBLISHED.filter((c) => !newPrefs.includes(c)).flatMap(load);
const newSpots = newPrefs.flatMap((c) => load(c).map((s) => ({ ...s, pref: c })));
await fillP31([...new Set([...oldSpots, ...newSpots].map((s) => s.qid))]);
const oldClasses = new Set(oldSpots.flatMap((s) => cache.p31[s.qid] || []));
const byClass = {};
for (const s of newSpots) for (const c of cache.p31[s.qid] || []) if (!oldClasses.has(c)) (byClass[c] = byClass[c] || []).push(s);
await fillLabels(Object.keys(byClass));
fs.writeFileSync(cachePath, JSON.stringify(cache));
const rows = Object.entries(byClass).sort((a, b) => b[1].length - a[1].length);
console.log(`新しい県 ${newPrefs.join(',')}: スポット${newSpots.length}件、公開中の県に無い分類 ${rows.length}種`);
for (const [c, ss] of rows) {
  console.log(`\n■ ${cache.labels[c]}（${c}）${ss.length}件`);
  for (const s of ss.slice(0, Number(process.env.LIMIT||12))) console.log(`   ${s.pref} ${s.qid} ${s.name}｜${s.muni || ''}｜${s.desc.slice(0, 60)}`);
  if (ss.length > 12) console.log(`   …ほか${ss.length - 12}件`);
}
const noP31 = newSpots.filter((s) => (cache.p31[s.qid] || []).length === 0);
console.log(`\n■ P31が無い ${noP31.length}件`);
for (const s of noP31) console.log(`   ${s.pref} ${s.qid} ${s.name}｜${s.desc.slice(0, 80)}`);
