// 回帰の基準値（config/regression-baseline.json）に、新しい県の代表駅を書き足す（【82】）。
// 値は verify-regression.js と同じ計算で data/derived/pref/{コード}/ から出す（baseline.mjs と同じ）。
// 書き方はファイルの今の形（駅ごとに budgets を1行）に合わせ、県の節を prefectures の最後に足す。
// 使い方: node scripts/expansion/add-baseline.mjs <追加するもの.json>
//   { "code": "32", "pref_name": "島根県", "generated_at": "2026-12-20", "note": "選んだ理由",
//     "departures": [{ "display_name": "駅名", "note": "…" }, …] }
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const u = (p) => pathToFileURL(path.join(R, p)).href;
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf-8'));
const FILE = R + 'config/regression-baseline.json';
const text = fs.readFileSync(FILE, 'utf-8');
if (JSON.parse(text).prefectures[spec.code]) throw new Error(`${spec.code} はもう基準値にあります`);

global.window = { EMBEDDED_SPOT_RANKING_CONFIG: JSON.parse(fs.readFileSync(R + 'config/spot-ranking-config.json', 'utf-8')) };
const { FareCalculator } = await import(u('assets/js/fare-calculator.js'));
const { SpotFinder } = await import(u('assets/js/spot-finder.js'));
const { mergeIndexedSpotRegions } = await import(u('assets/js/gtfs-loader.js'));
const rj = (f) => JSON.parse(fs.readFileSync(R + `data/derived/pref/${spec.code}/${f}`, 'utf-8'));
const data = { fareData: rj('fare-lookup-tables.json'), stopsMetadata: rj('stops-metadata.json'), routeInfo: rj('route-info.json'), routeDetails: rj('route-details.json'), stations: rj('stations.json') };
const merged = mergeIndexedSpotRegions([rj('spots-by-station.json')]);
data.spots = merged.spots; data.spotsByStation = merged.spotsByStation;
const fc = new FareCalculator(data); const sf = new SpotFinder(data);

const blocks = [];
for (const dep of spec.departures) {
  const ids = Object.entries(data.stations).filter(([, s]) => s.display_name === dep.display_name);
  if (ids.length !== 1) throw new Error(`${dep.display_name}: 同じ表示名の駅が${ids.length}件（1件でないと基準にできません）`);
  // 【82】verify-render は駅名で探すため、ほかの県（作った県すべて）に同じ名前の駅があると別の県の駅を検索してしまう
  // （愛知の半田駅前が徳島〈つるぎ町〉の半田駅前と重なり、verify-render が食い違いで落ちた）。
  for (const other of fs.readdirSync(R + 'data/derived/pref')) {
    if (other === spec.code || !fs.existsSync(R + `data/derived/pref/${other}/stations.json`)) continue;
    const st = JSON.parse(fs.readFileSync(R + `data/derived/pref/${other}/stations.json`, 'utf-8'));
    if (Object.values(st).some((s) => s.display_name === dep.display_name)) {
      throw new Error(`${dep.display_name}: 県${other}にも同じ名前の駅があります（verify-render が名前で探すため、基準にできません）`);
    }
  }
  const parts = [];
  for (const b of [400, 1000, 2000]) {
    const cum = await fc.calculateReachable(ids[0][0], b);
    const all = await sf.findSpots(cum);
    const band = all.filter((s) => s.source_round_trip_fare > b - 200);
    const tr = band.filter((s) => s.source_reach_by === 'transfer').length;
    parts.push(`"${b}": { "reachable": ${cum.length}, "spots": ${band.length}${b === 2000 ? `, "transfer": ${tr}` : ''} }`);
  }
  console.log(`${dep.display_name}: ${parts.join(', ')}`);
  blocks.push([
    '        {',
    `          "display_name": ${JSON.stringify(dep.display_name)},`,
    `          "note": ${JSON.stringify(dep.note)},`,
    `          "budgets": { ${parts.join(', ')} }`,
    '        }',
  ].join('\n'));
}
const section = [
  `    ${JSON.stringify(spec.code)}: {`,
  `      "pref_name": ${JSON.stringify(spec.pref_name)},`,
  `      "generated_at": ${JSON.stringify(spec.generated_at)},`,
  `      "generated_at_note": ${JSON.stringify(spec.note)},`,
  '      "departures": [',
  blocks.join(',\n'),
  '      ]',
  '    }',
].join('\n');

// prefectures の最後の県の閉じ括弧（ファイルの終わりの「    }\n  }\n}」）の後ろに足す
const eol = text.includes('\r\n') ? '\r\n' : '\n';
const norm = text.replace(/\r\n/g, '\n');
const m = norm.match(/\n {4}\}\n {2}\}\n\}\n?$/);
if (!m) throw new Error('ファイルの終わりの形が想定と違います');
const out = norm.slice(0, m.index) + '\n    },\n' + section + '\n  }\n}\n';
const parsed = JSON.parse(out);
if (!parsed.prefectures[spec.code] || parsed.prefectures[spec.code].departures.length !== spec.departures.length) throw new Error('書き足しに失敗しました');
fs.writeFileSync(FILE, out.replace(/\n/g, eol));
console.log(`回帰の基準値に ${spec.code}（${spec.pref_name}）の${spec.departures.length}駅を足しました`);
