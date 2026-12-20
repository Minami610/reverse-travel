// 公開中の全県（docs/data）の数をまとめる（【82】、報告・発表資料用）。
// 出発地にできる駅（駅の一覧＝station-index.json の数）、停留所、行き先の場所（県をまたいで同じ QID は1つ）、
// 紹介文、写真、作者とライセンスが取れた写真、フィード（対象外の数も）。
// 使い方: node scripts/expansion/totals.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';

const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const read = (p) => JSON.parse(fs.readFileSync(R + p, 'utf-8'));
const pub = read('docs/data/national/published-prefectures.json');
const codes = (pub.published || pub.prefectures || pub).map((x) => (typeof x === 'string' ? x : x.code));
const sources = read('docs/data/national/data-sources.json');

let stations = 0; let stops = 0;
const spots = new Map();
for (const c of codes) {
  stations += Object.keys(read(`docs/data/pref/${c}/stations.json`)).length;
  const s = read(`docs/data/pref/${c}/spots-by-station.json`);
  stops += Object.keys(s.stations).length;
  s.spotsIndex.forEach((q, i) => { if (!spots.has(q)) spots.set(q, s.spots[i]); });
}
const all = [...spots.values()];
const credited = all.filter((x) => x.image_credit && (x.image_credit.license || x.image_credit.public_domain));
console.log(JSON.stringify({
  prefectures: codes.length,
  codes: codes.join(','),
  departure_stations: stations,
  stops,
  places_unique: all.length,
  with_description: all.filter((x) => x.description).length,
  with_photo: all.filter((x) => x.image).length,
  photo_with_author_and_license: credited.length,
  feeds: sources.feeds.length,
  feeds_excluded: (sources.excluded_feeds || []).length,
}, null, 2));
