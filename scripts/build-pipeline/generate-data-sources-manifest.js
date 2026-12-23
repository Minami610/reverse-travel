/**
 * generate-data-sources-manifest.js - アプリ画面の出典表示用マニフェスト生成
 *
 * 【背景】応募条件の必須表示「データの出典（公共交通オープンデータセンター／
 * gtfs-data.jp提供である旨。CC BYのフィードは各公開元も明記）」を、
 * ハードコードした文字列ではなくビルド時の実データから組み立てる。
 * ハードコードした文言は実態と食い違っても気づけない（実際、当初の実装は
 * 「gtfs-data.jpから取得」と書きながら実体はことでん直取得だった）。
 * ここで生成する data-sources.json だけが出典表示の情報源であり、
 * フロントエンド（#about-feed-list）はこれをそのまま描画する。
 *
 * 各フィードについて、config/target-operators.json の source_category
 * （「取得元をどう分類するか」は事業者ごとに人間が判断する情報のため設定ファイル側の責務）と、
 * ダウンロード済みGTFSの feed_info.txt（発行元・フィード版・データ期間。GTFS標準項目で
 * 検証可能な事実）を突き合わせて出力する。ライセンスはGTFSに標準項目がなく
 * feed_info.txtにも記載がないため、「表記なし」を正直に出す（CC BYと決め打ちしない）。
 *
 * 【2026-10-01追記】options.excludedOperatorsを渡すと、検索対象から除外した
 * フィード（運賃データなし・ライセンス非許可等）もexcluded_feedsとして出力する。
 * 「運賃は手で書き足さない」方針のため使っていないデータがある（例：富山地方鉄道
 * 市内電車）ことを、ハードコードせずマニフェストから機械的に出典画面に表示する。
 */

import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, '../../config/target-operators.json');
const defaultRawGtfsDir = path.join(__dirname, '../../data/raw-gtfs');
const defaultOutputPath = path.join(__dirname, '../../data/derived/data-sources.json');

const ODPT_OR_GTFS_DATA_JP = new Set(['odpt', 'gtfs-data-jp']);

function readFeedInfo(rawGtfsDir, operatorId) {
  const feedInfoPath = path.join(rawGtfsDir, operatorId, 'feed_info.txt');
  if (!fs.existsSync(feedInfoPath)) return null;

  const records = parse(fs.readFileSync(feedInfoPath, 'utf-8').replace(/\r+\n/g, '\r\n'), {
    bom: true,
    columns: true,
    // 【82】途中の空行（田野町のroutes.txtの4行目）で止まらないようにする
    skip_empty_lines: true,
    // 【85】見出しの行末に余分なカンマ（空の列）がある（大東市のfare_attributes.txt）ときも止まらないようにする
    relax_column_count: true,
  });
  // feed_info.txtは仕様上1行のみ。複数行あっても最初の行を決定的に採用する。
  return records[0] || null;
}

function getFetchedAt(rawGtfsDir, operatorId) {
  const zipPath = path.join(rawGtfsDir, operatorId, 'data.zip');
  if (fs.existsSync(zipPath)) {
    return fs.statSync(zipPath).mtime.toISOString();
  }
  const dirPath = path.join(rawGtfsDir, operatorId);
  if (fs.existsSync(dirPath)) {
    return fs.statSync(dirPath).mtime.toISOString();
  }
  return null;
}

/**
 * @param {{operators?: Array, rawGtfsDir?: string, outputPath?: string, coverage?: {prefectures: string[], note: string|null}}} options
 *   省略時は従来どおりconfig/target-operators.jsonとdata/raw-gtfs・data/derived/data-sources.jsonを使う。
 */
export function generateDataSourcesManifest(options = {}) {
  console.log('📋 データ出典マニフェスト生成中...');

  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const operators = options.operators || config.phase1_operators || [];
  const rawGtfsDir = options.rawGtfsDir || defaultRawGtfsDir;
  const outputPath = options.outputPath || defaultOutputPath;

  const feeds = operators.map((operator) => {
    const feedInfo = readFeedInfo(rawGtfsDir, operator.id);
    const fetchedAt = getFetchedAt(rawGtfsDir, operator.id);

    if (!feedInfo) {
      console.warn(`  ⚠️  ${operator.name}: feed_info.txt が見つかりません（未取得の可能性）`);
    }

    return {
      operator_id: operator.id,
      operator_name: operator.name,
      feed_publisher_name: feedInfo?.feed_publisher_name || null,
      feed_publisher_url: feedInfo?.feed_publisher_url || null,
      feed_version: feedInfo?.feed_version || null,
      feed_start_date: feedInfo?.feed_start_date || null,
      feed_end_date: feedInfo?.feed_end_date || null,
      source_category: operator.source_category || 'unknown',
      source_category_label: operator.source_category_label || '分類未設定',
      source_category_note: operator.source_category_note || null,
      source_url: operator.gtfs_url,
      // GTFSに標準のライセンス項目はなく、feed_info.txtにも記載がない。
      // config側の license_label は「フィード自体の記載」ではなく、公開元サイトの
      // 別ページ等で人間が個別に確認した事実（license_source_url/note参照）。
      // 未確認の事業者については決め打ちせず「表記なし」を正直に出す。
      license_label: operator.license_label || 'ライセンス表記が確認できていません（要確認）',
      license_url: operator.license_url || null,
      license_source_url: operator.license_source_url || null,
      license_source_note: operator.license_source_note || null,
      fetched_at: fetchedAt,
    };
  });

  const byCategory = feeds.reduce((acc, feed) => {
    acc[feed.source_category] = (acc[feed.source_category] || 0) + 1;
    return acc;
  }, {});
  const odptOrGtfsDataJpCount = feeds.filter((f) => ODPT_OR_GTFS_DATA_JP.has(f.source_category)).length;

  // 対応地域（アプリ内マニュアルの「出発地として対応している地域」表示用）。build-prefecture.js
  // 経由ではoptions.coverageで都道府県ごとの値を渡す。省略時は従来どおり
  // target-operators.json の phase1_region（香川県）をそのまま反映する。
  const coverage = options.coverage || {
    prefectures: config.phase1_region ? [config.phase1_region] : [],
    note: config.phase1_note || null,
  };

  // 対象外としたフィード（運賃データなし・ライセンス非許可等で除外）。
  // 「運賃は手で書き足さない」方針のため、富山地方鉄道市内電車のような
  // フィードを検索対象に含めることはしないが、なぜ使っていないデータが
  // あるのかをアプリの出典画面で正直に説明する（2026-10-01、段階1(b)で追加）。
  const excludedFeeds = (options.excludedOperators || []).map((e) => ({
    operator_id: e.operator,
    operator_name: e.operator_name || e.operator,
    reason: e.reason,
  }));

  const manifest = {
    generated_at: new Date().toISOString(),
    feeds,
    excluded_feeds: excludedFeeds,
    summary: {
      total: feeds.length,
      by_category: byCategory,
      odpt_or_gtfs_data_jp_count: odptOrGtfsDataJpCount,
      excluded_total: excludedFeeds.length,
    },
    coverage,
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(manifest, null, 2));

  console.log(`  - 合計 ${feeds.length} フィード`);
  for (const [category, count] of Object.entries(byCategory)) {
    console.log(`    - ${category}: ${count}件`);
  }
  if (odptOrGtfsDataJpCount > 0) {
    console.log(`  ✅ 公共交通オープンデータセンター／gtfs-data.jp 由来のフィード: ${odptOrGtfsDataJpCount}件`);
  } else {
    console.log(
      '  ℹ️  公共交通オープンデータセンター／gtfs-data.jp 由来のフィードは現時点で0件です（応募条件の「主たるデータ源」化は未達。' +
      '他データソースの併用自体は応募条件違反ではないが、gtfs-data.jp API v2への移行を段階2で実施予定）。'
    );
  }
  console.log(`  - 対応地域: ${coverage.prefectures.join('、') || '(未設定)'}`);
  if (excludedFeeds.length > 0) {
    console.log(`  - 対象外としたフィード: ${excludedFeeds.length}件`);
    for (const f of excludedFeeds) console.log(`      ${f.operator_name}: ${f.reason}`);
  }
  console.log(`✅ データ出典マニフェストを生成: ${outputPath}\n`);

  return manifest;
}

// 実行
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  generateDataSourcesManifest();
}
