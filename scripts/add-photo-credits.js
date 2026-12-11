/**
 * add-photo-credits.js - 作り直さずに、ビルド済みの県の写真に作者とライセンスを付ける（【80】）
 *
 * build-prefecture.js は【ステップ3c】で同じことをするが、Wikidataを取り直すと場所の顔ぶれも変わる。
 * 写真の作者だけを足したいとき（【80】の香川・石川）は、これで data/derived/pref/{コード}/spots-by-station.json に
 * image_credit を足す（場所・紹介文・写真そのものは変えない）。そのあと generate-site-data.js で docs/data へ出す。
 *
 * 使い方：node scripts/add-photo-credits.js 37 17
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { addPhotoCredits } from './build-pipeline/photo-credits.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const codes = process.argv.slice(2);
if (codes.length === 0) {
  console.error('使い方: node scripts/add-photo-credits.js <都道府県コード> [...]');
  process.exit(1);
}

const failed = [];
for (const code of codes) {
  const codeStr = String(Number(code)).padStart(2, '0');
  const spotsPath = path.join(__dirname, '..', 'data', 'derived', 'pref', codeStr, 'spots-by-station.json');
  if (!fs.existsSync(spotsPath)) {
    console.error(`❌ ${spotsPath} がありません（先に build-prefecture.js ${codeStr} を実行してください）`);
    failed.push(codeStr);
    continue;
  }
  try {
    const data = JSON.parse(fs.readFileSync(spotsPath, 'utf-8'));
    if (!Array.isArray(data.spots) || data.spots.length === 0) throw new Error('スポットが0件です');
    await addPhotoCredits(data.spots, `都道府県コード${codeStr}`);
    fs.writeFileSync(spotsPath, JSON.stringify(data));
    console.log(`✅ ${spotsPath}`);
  } catch (e) {
    console.error(`❌ ${codeStr}: ${e.message}`);
    failed.push(codeStr);
  }
}
if (failed.length > 0) {
  console.error(`失敗: ${failed.join(', ')}`);
  process.exit(1);
}
