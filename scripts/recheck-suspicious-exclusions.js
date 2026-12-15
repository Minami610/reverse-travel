/**
 * recheck-suspicious-exclusions.js - 誤除外チェックで取れなかった範囲を取り直す（【81】）
 *
 * 使い方: node scripts/recheck-suspicious-exclusions.js {都道府県コード} [--interval-sec=60] [--rounds=3]
 *
 * ビルドの誤除外チェック（checkSuspiciousExclusions）はWDQSの502・429・タイムアウトで一部の範囲を
 * 取りこぼすことがある（取りこぼしてもビルドは止めない、ログ専用のチェックのため）。
 * 取りこぼした範囲は data/derived/pref/{コード}/spot-diff-report.json の suspiciousCheckGaps に残る。
 * このスクリプトはその範囲だけを、間を空けて（WDQSへの配慮）取り直し、
 * - 取れた範囲の「誤除外の疑い」（記事・画像・sitelinks>=3なのに除外されている、既知のノイズを除く）を一覧で出す
 * - まだ取れない範囲を suspiciousCheckGaps に残し、取れた分を suspiciousCheckRechecked に記録する
 * 取れない範囲が残ったら exit 2（公開前に報告へ書く）。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchExcludedItemsForLogging } from './build-pipeline/generate-spots-by-region.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const code = String(args.find((a) => /^[0-9]+$/.test(a)) || '').padStart(2, '0');
if (code === '00') {
  console.error('使い方: node scripts/recheck-suspicious-exclusions.js {都道府県コード} [--interval-sec=60] [--rounds=3]');
  process.exit(1);
}
const opt = (name, def) => Number((args.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || def);
const intervalMs = opt('interval-sec', 60) * 1000;
const rounds = opt('rounds', 3);

const reportPath = path.join(__dirname, `../data/derived/pref/${code}/spot-diff-report.json`);
if (!fs.existsSync(reportPath)) throw new Error(`見つかりません: ${reportPath}（先に build-prefecture.js でビルドする）`);
const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../config/spot-config.json'), 'utf-8'));
const noise = new Set((config.suspicious_exclusion_noise_filter?.qids || []).map((q) => (typeof q === 'string' ? q : q.qid)));
const confirmed = new Set((config.suspicious_exclusion_confirmed_qids?.qids || []).map((q) => (typeof q === 'string' ? q : q.qid)));

const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
let gaps = report.suspiciousCheckGaps || [];
const rechecked = report.suspiciousCheckRechecked || [];
console.log(`🔁 [${code}] 誤除外チェックの取り直し: 取れなかった範囲 ${gaps.length}件（間隔${intervalMs / 1000}秒、最大${rounds}回）`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const box = (b) => `lon[${b.west.toFixed(4)}, ${b.east.toFixed(4)}] lat[${b.south.toFixed(4)}, ${b.north.toFixed(4)}]`;

for (let round = 1; round <= rounds && gaps.length > 0; round += 1) {
  const still = [];
  for (const gap of gaps) {
    const sub = [];
    // 取れなかった範囲（深さ6）を、さらに1段だけ分けて取り直す（depth=5から始める）
    const items = await fetchExcludedItemsForLogging(gap.bbox, { suspiciousOnly: true, label: `${code} 取り直し`, depth: 5, gaps: sub });
    if (sub.length > 0) {
      still.push(...sub.map((s) => ({ bbox: s.bbox, reason: s.reason })));
      console.warn(`   ⚠️  ${box(gap.bbox)}: まだ取れない部分 ${sub.length}件（${sub.map((s) => s.reason).join('、')}）`);
    } else {
      const found = items.filter((it) => !it.instanceOfQids.some((q) => noise.has(q)));
      const unconfirmed = found.filter((it) => !confirmed.has(it.id));
      rechecked.push({ bbox: gap.bbox, at: new Date().toISOString(), suspicious: found.map((it) => ({ qid: it.id, name: it.name, p31: it.instanceOfQids, confirmed: confirmed.has(it.id) })) });
      console.log(`   ✅ ${box(gap.bbox)}: 誤除外の疑い ${found.length}件（未確認 ${unconfirmed.length}件）`);
      for (const it of unconfirmed) console.log(`      - ${it.id} ${it.name} [${it.instanceOfQids.join(', ')}]`);
    }
    await sleep(intervalMs);
  }
  gaps = still;
  if (gaps.length > 0 && round < rounds) console.log(`   ⏳ ${gaps.length}件が残った。${round + 1}回目へ`);
}

report.suspiciousCheckGaps = gaps;
report.suspiciousCheckRechecked = rechecked;
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
if (gaps.length > 0) {
  console.warn(`❌ [${code}] 取り直しても取れない範囲が ${gaps.length}件残った: ${gaps.map((g) => `${box(g.bbox)}（${g.reason}）`).join('、')}`);
  process.exit(2);
}
console.log(`✅ [${code}] 誤除外チェックの欠落は0件`);
