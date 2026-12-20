// 作り終えた県の場所（data/derived/pref/{コード}/spots-by-station.json）から、config/spot-config.json の
// 個別除外（individual_exclusions）に入っている QID を取り除く（【82】）。
//
// ビルドでも個別除外は「Wikidataから取った項目の一覧」を QID で絞るだけ（generate-spots-by-region.js、
// 駅ごとの件数の上限なども無い）のため、作り直したときと同じ結果になる。作り直すと Wikidata を取り直して
// 数時間かかり、場所の顔ぶれも変わるため、個別除外を足しただけのときはこれを使う。
// 取り除くのは個別除外だけ。除外クラスを変えたときは作り直す。
//
// 使い方: node scripts/expansion/apply-exclusions.mjs <コード,コード,...>
import fs from 'fs';
import { fileURLToPath } from 'url';

const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const cfg = JSON.parse(fs.readFileSync(R + 'config/spot-config.json', 'utf-8'));
const excluded = new Set((cfg.individual_exclusions?.qids || []).map((x) => x.qid));

for (const code of process.argv[2].split(',')) {
  const file = R + `data/derived/pref/${code}/spots-by-station.json`;
  const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const { spotsIndex, spots, stations } = data;
  if (!Array.isArray(spotsIndex) || spotsIndex.length !== spots.length) throw new Error(`${code}: spotsIndex と spots の数が合いません`);
  const newIndexOf = new Map(); // 古い番号 → 新しい番号
  const keptIndex = []; const keptSpots = []; const removed = [];
  spotsIndex.forEach((qid, i) => {
    if (excluded.has(qid)) { removed.push(`${qid} ${spots[i].name}`); return; }
    newIndexOf.set(i, keptIndex.length);
    keptIndex.push(qid); keptSpots.push(spots[i]);
  });
  let pairsBefore = 0; let pairsAfter = 0;
  const newStations = {};
  for (const [stationId, list] of Object.entries(stations)) {
    pairsBefore += list.length;
    const kept = [];
    for (const entry of list) {
      const n = newIndexOf.get(entry[0]);
      if (n === undefined) continue; // 取り除いた場所
      kept.push([n, ...entry.slice(1)]);
    }
    pairsAfter += kept.length;
    newStations[stationId] = kept; // 場所が0件になった停留所も、ビルドと同じく空の配列で残す
  }
  if (keptSpots.length === 0) throw new Error(`${code}: 場所が0件になります`);
  if (removed.length === 0) { console.log(`${code}: 取り除くものはありません（場所${spots.length}件）`); continue; }
  fs.writeFileSync(file, JSON.stringify({ ...data, spotsIndex: keptIndex, spots: keptSpots, stations: newStations }));
  console.log(`${code}: 場所 ${spots.length}→${keptSpots.length}件（駅と場所の組 ${pairsBefore}→${pairsAfter}、場所のある停留所 ${Object.values(stations).filter((l) => l.length).length}→${Object.values(newStations).filter((l) => l.length).length}）`);
  console.log(`   取り除いた：${removed.join('、')}`);
}
