/**
 * generate-spots-by-region.js - 観光スポット情報生成（地域一括取得方式）
 *
 * generate-spots.json.js の「停留所ごとに半径3km検索」方式は、
 * クエリ数が停留所数に比例するため全国規模では非現実的（試算：数日オーダー）。
 * 本モジュールは地域（都道府県など）単位でバウンディングボックス一括検索を行い、
 * 停留所との距離判定はすべてローカルで行うことでWikidataへのクエリ数を
 * 「停留所数」ではなく「地域の分割数」に比例させる。
 *
 * 除外クラスリスト・地図画像フィルタ・サイトリンク方式（Wikipedia全文検索を使わず
 * Wikidataのサイトリンクから直接記事タイトルを得る）は generate-spots.json.js と共通。
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  enrichSpotsBatchWithWikipedia,
  calculateDistance,
  isProblematicImage,
} from './generate-spots.json.js';
import { qleverQuery } from './qlever-wikidata.js';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * 高速バス等、実在するが他都道府県に所在する停留所（例：高知県の事業者が運行する
 * 「バスタ新宿」「梅田」等の高速バス停留所）をbbox計算から除外する。
 *
 * 【背景】GTFSフィードは feed_pref_id で1つの都道府県に丸ごと割り当てられるが、
 * 高速バスは実際に他県の停留所を含む。これをそのままbbox計算に含めると、
 * 県全体のはずのbboxが日本の広範囲（実測：高知県で東京・大阪まで拡大）に
 * 膨れ上がり、WDQSが確実にタイムアウトする。
 *
 * 【方式】中央値（外れ値に強い）を中心点とし、そこからの距離の90パーセンタイル値の
 * 3倍（最低50km）を閾値とする。都道府県内の停留所は中央値付近に密集するため
 * 90パーセンタイルは小さい値になり、他県の飛び地だけが閾値を大きく超えて弾かれる。
 */
export function filterGeographicOutliers(stops) {
  if (stops.length < 3) return { kept: stops, excluded: [] };

  const medianLat = median(stops.map((s) => s.stop_lat));
  const medianLon = median(stops.map((s) => s.stop_lon));
  const distances = stops.map((s) => calculateDistance(medianLat, medianLon, s.stop_lat, s.stop_lon));
  const sortedDist = [...distances].sort((a, b) => a - b);
  const p90 = sortedDist[Math.floor(sortedDist.length * 0.9)];
  const threshold = Math.max(p90 * 3, 50);

  const kept = [];
  const excluded = [];
  stops.forEach((s, i) => {
    (distances[i] <= threshold ? kept : excluded).push(s);
  });
  return { kept, excluded, medianLat, medianLon, threshold };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const spotConfigPath = path.join(__dirname, '../../config/spot-config.json');
const spotConfig = JSON.parse(fs.readFileSync(spotConfigPath, 'utf-8'));
const excludedClassQids = spotConfig.excluded_classes.qids
  .map((qid) => `wd:${qid}`)
  .join(' ');
const protectedClassQids = (spotConfig.protected_classes?.qids || [])
  .map((qid) => `wd:${qid}`)
  .join(' ');
const individualOverrideQids = (spotConfig.individual_overrides?.qids || []).map((entry) => entry.qid);
const individualOverrideValues = individualOverrideQids.map((qid) => `wd:${qid}`).join(', ');
const individualExclusionQidSet = new Set(
  (spotConfig.individual_exclusions?.qids || []).map((entry) => entry.qid)
);
const guardTestApprovedConflicts = spotConfig.guard_test_approved_conflicts?.entries || [];
const noiseFilterQidSet = new Set(
  (spotConfig.suspicious_exclusion_noise_filter?.qids || []).map((entry) => entry.qid)
);
const suspiciousConfirmedQidSet = new Set(
  (spotConfig.suspicious_exclusion_confirmed_qids?.qids || []).map((entry) => entry.qid)
);

const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';
// Wikimediaの決まりで、User-Agentにはアプリ名と連絡先（リポジトリのURL）を入れる（generate-spots.json.jsと同じ）。
const WIKIDATA_USER_AGENT = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';

// 市区町村→都道府県 対応表（scripts/build-pipeline/generate-municipality-table.js で生成）。
// 未生成の場合はnullのまま扱い、resolvePrefecture()は常にフォールバックを返す。
const municipalityTablePath = path.join(
  __dirname,
  '../../data/derived/national/municipality-to-pref.json'
);
const PREF_NAMES = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
  '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
  '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県',
];
const GENERATE_MUNICIPALITY_TABLE_HINT =
  '以下を実行して対応表を生成してください:\n  node scripts/build-pipeline/generate-municipality-table.js';

/**
 * 市区町村→都道府県対応表を読み込む。
 *
 * 【背景】このファイルはdata/derived/配下にあり.gitignore対象のため、gitには
 * 追跡されない。未生成のまま気づかずビルドすると、resolvePrefecture()が
 * 常にpref:nullを返し、全項目がbboxベースのフォールバックに静かに流れる
 * （フォールバック率100%）。「各段階で件数をログし、0件なら失敗させる」
 * 方針に基づき、ファイル欠如・47都道府県のいずれかが欠落、のどちらも
 * 警告ではなく即座にエラーで停止させる。
 */
function loadMunicipalityTable() {
  if (!fs.existsSync(municipalityTablePath)) {
    throw new Error(
      `【致命的エラー】市区町村→都道府県対応表が見つかりません: ${municipalityTablePath}\n${GENERATE_MUNICIPALITY_TABLE_HINT}`
    );
  }
  const table = JSON.parse(fs.readFileSync(municipalityTablePath, 'utf-8'));
  const presentPrefs = new Set(Object.values(table));
  const missing = PREF_NAMES.filter((pref) => !presentPrefs.has(pref));
  if (missing.length > 0) {
    throw new Error(
      `【致命的エラー】市区町村→都道府県対応表に以下の都道府県が見つかりません: ${missing.join(', ')}\n` +
        `対応表が壊れているか古い可能性があります。${GENERATE_MUNICIPALITY_TABLE_HINT}`
    );
  }
  console.log(`✅ 市区町村→都道府県対応表を読み込み（${Object.keys(table).length}エントリ、47都道府県すべて確認済み）`);
  return table;
}

const municipalityTable = loadMunicipalityTable();

/**
 * P131の1〜2ホップ先の地名ラベルから都道府県を判定する。
 *
 * 【背景】bboxクエリのP131は直接値のみ（非再帰）で取得している。実測（富山県、
 * 1,379件）では、直接P131が都道府県そのものなのは7.5%、市区町村名として
 * 解決できるのが74.8%、町丁・大字など市区町村より下位の粒度（例:
 * 「石引」金沢市内の町丁）が5.4%、P131自体が0件が12.4%だった。
 * 町丁レベルの5.4%は市区町村テーブルでは解決できないが、そのP131をもう1段
 * 辿れば市区町村に到達する（石引→金沢市）ため、hop2まで見ることで
 * フォールバック率を17.8%（5.4%+12.4%）から12.4%まで下げられる。
 *
 * @returns {{ pref: string|null, hops: 0|1|2|null }}
 *   hops=0: P131自体が都道府県そのもの
 *   hops=1: P131（1段目）が市区町村テーブルで解決
 *   hops=2: P131の1段目が町丁等で不明、2段目で市区町村テーブルにより解決
 *   pref=null: いずれも解決できず、呼び出し側でbboxベースにフォールバックする
 */
const PREF_NAME_SET = new Set(PREF_NAMES);

export function resolvePrefecture(item) {
  for (const label of item.loc1Labels || []) {
    if (PREF_NAME_SET.has(label)) return { pref: label, hops: 0 };
  }
  for (const label of item.loc1Labels || []) {
    if (municipalityTable[label]) return { pref: municipalityTable[label], hops: 1 };
  }
  for (const label of item.loc2Labels || []) {
    if (municipalityTable[label]) return { pref: municipalityTable[label], hops: 2 };
  }
  return { pref: null, hops: null };
}

/**
 * hop0/hop1で都道府県が確定しなかった項目だけを対象に、P131をもう1段だけ
 * 追加クエリで辿る（石引→金沢市のように町丁レベルの1段先で解決するケース）。
 *
 * 【背景】主クエリ自体にP131を2ホップ分組み込むと、bbox一括取得の対象が
 * 数百〜千件規模のため負荷が大きく、富山県で主クエリが57秒→予防的分割で
 * 114秒に倍増した（全国では京都・大阪等の密集県でさらに悪化する）。
 * 一方、この追加クエリは「未解決だった項目（実測: 富山県で約20%）」だけを
 * 対象にするため、件数が絞られ高速に完了する。QID重複排除
 * （mergeIndexedSpotRegions）が既にある前提では、ここで一部が解決できなくても
 * 実害はフォールバック配置される程度に留まるため、主クエリを重くしてまで
 * 全件に2ホップ目を組み込む必要はない。
 */
export async function resolveUnresolvedPrefecturesViaFollowUp(items) {
  const targets = items.filter((item) => {
    if ((item.loc1Labels || []).length === 0) return false; // P131が0件はそもそも追加クエリでも解決しない
    return resolvePrefecture(item).pref === null;
  });

  if (targets.length === 0) {
    console.log('   → 県判定の追加クエリ: 対象0件のためスキップ');
    return { targetCount: 0, resolvedCount: 0, elapsedMs: 0 };
  }

  console.log(`   → 県判定の追加クエリ実行中... (対象${targets.length}件)`);
  const values = targets.map((item) => `wd:${item.id}`).join(' ');
  const query = `
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wd: <http://www.wikidata.org/entity/>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    SELECT ?item (GROUP_CONCAT(DISTINCT STR(?loc2Label); separator="|") AS ?loc2Labels) WHERE {
      VALUES ?item { ${values} }
      ?item wdt:P131 ?loc1.
      ?loc1 wdt:P131 ?loc2.
      ?loc2 rdfs:label ?loc2Label. FILTER(LANG(?loc2Label) = "ja")
    }
    GROUP BY ?item
  `;

  if (sparqlBackend === 'qlever') {
    const r = await qleverQuery(query);
    if (!r.ok) {
      console.warn(`   ⚠️  県判定の追加クエリ失敗（QLever）: ${r.reason}（フォールバックのまま続行）`);
      return { targetCount: targets.length, resolvedCount: 0, elapsedMs: r.elapsedMs || 0 };
    }
    const loc2ByQidQ = new Map();
    for (const binding of r.bindings) {
      loc2ByQidQ.set(qidFromUri(binding.item.value), splitConcat(binding.loc2Labels?.value));
    }
    let resolvedQ = 0;
    for (const item of targets) {
      item.loc2Labels = loc2ByQidQ.get(item.id) || [];
      if (resolvePrefecture(item).pref !== null) resolvedQ += 1;
    }
    console.log(`   → 県判定の追加クエリ完了（QLever）: 対象${targets.length}件中${resolvedQ}件を追加解決 (${r.elapsedMs}ms)`);
    return { targetCount: targets.length, resolvedCount: resolvedQ, elapsedMs: r.elapsedMs };
  }
  const t0 = Date.now();
  const params = new URLSearchParams({ query, format: 'json' });
  const response = await fetch(WIKIDATA_SPARQL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/sparql-results+json',
      'User-Agent': WIKIDATA_USER_AGENT,
    },
    body: params,
    signal: AbortSignal.timeout(BOX_QUERY_TIMEOUT_MS),
  });
  const elapsedMs = Date.now() - t0;

  if (!response.ok) {
    console.warn(`   ⚠️  県判定の追加クエリ失敗: HTTP ${response.status}（${elapsedMs}ms、フォールバックのまま続行）`);
    return { targetCount: targets.length, resolvedCount: 0, elapsedMs };
  }

  const data = await response.json();
  const loc2ByQid = new Map();
  for (const binding of data.results.bindings) {
    loc2ByQid.set(qidFromUri(binding.item.value), splitConcat(binding.loc2Labels?.value));
  }

  let resolvedCount = 0;
  for (const item of targets) {
    item.loc2Labels = loc2ByQid.get(item.id) || [];
    if (resolvePrefecture(item).pref !== null) resolvedCount += 1;
  }

  console.log(
    `   → 県判定の追加クエリ完了: 対象${targets.length}件中${resolvedCount}件を追加解決 (${elapsedMs}ms)`
  );
  return { targetCount: targets.length, resolvedCount, elapsedMs };
}

// WDQSのサーバー側クエリタイムアウトは60秒。それより長めに取り、
// 純粋なネットワーク/クライアント都合のタイムアウトと区別する。
const BOX_QUERY_TIMEOUT_MS = 70000;
const BOX_QUERY_MAX_RETRIES = 2; // 分割前に同じ範囲で最大2回リトライ（WDQS側の負荷変動対策）
const BOX_QUERY_RETRY_BACKOFF_MS = [5000, 15000];
// 【81】4→6。岐阜（名古屋の中心部）と徳島（大阪の中心部）で、深さ4の同じ範囲が2回続けてHTTP 500になった
// （WDQSの混み具合ではなく、項目が密集した都市の中心部では1/256の範囲でもクエリが重すぎる）。
// 分けるのは失敗したときと40秒をこえたときだけで、分けても取れる項目の集まりは同じため、今までの県の結果は変わらない。
const MAX_SPLIT_DEPTH = 6; // 6回分割＝最大4096分割で打ち切り
// 除外統計（件数をログに出すだけ）は今までどおり深さ4まで。深くすると件数を数えるだけのクエリが大きく増え、
// ビルドが何時間も延びるため。誤除外チェックは欠落を減らしたいのでMAX_SPLIT_DEPTHまで分ける。
const STATS_MAX_SPLIT_DEPTH = 4;
// 【84】東京・大阪だけ深さ8まで分ける（Cowork了承）。東京・大阪の中心部は深さ6の範囲（1/4096）でも
// HTTP 500 が続き、作れなかった。ほかの県は深さ6のまま（setMaxSplitDepth() を呼ぶのは build-prefecture.js の
// 東京・大阪のときだけ）。分けるのは失敗したときと40秒をこえたときだけなので、取れる項目の集まりは変わらない。
let maxSplitDepth = MAX_SPLIT_DEPTH;
export function setMaxSplitDepth(depth) {
  maxSplitDepth = depth;
}

// 【85】問い合わせ先。'wdqs'（query.wikidata.org、今までどおり）か 'qlever'（qlever-wikidata.js）。
// 'qlever' にするのは build-prefecture.js の QLEVER_PREFS の県（東京）だけ。'qlever' のときは
// ガードテスト・範囲の取得・県判定の追加の問い合わせ・除外統計・誤除外チェックのすべてを QLever へ送り、
// WDQS には何も送らない（1/4 の石川の作り直しで WDQS に止められないため）。
let sparqlBackend = 'wdqs';
export function setSparqlBackend(backend) {
  if (!['wdqs', 'qlever'].includes(backend)) throw new Error(`知らない問い合わせ先です: ${backend}`);
  sparqlBackend = backend;
}
export function getSparqlBackend() {
  return sparqlBackend;
}
const SIBLING_QUERY_INTERVAL_MS = 800; // 兄弟クエリ間の間隔（WDQSへの配慮）
// WDQSの応答時間は日によって変動する（同じクエリが1回目504・2回目26秒等）。
// 成功しても40秒を超えた範囲は「今回はたまたま間に合っただけ」とみなし、
// 一度きりのバッチの安定性を優先して予防的に分割する。
const SLOW_RESPONSE_THRESHOLD_MS = 40000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 停留所群からバウンディングボックスを計算する（検索半径分のバッファ込み）。
 */
export function computeBoundingBox(stops, radiusKm) {
  const lats = stops.map((s) => s.stop_lat);
  const lons = stops.map((s) => s.stop_lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const centerLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;

  const latBuffer = radiusKm / 111;
  const lonBuffer = radiusKm / (111 * Math.cos(centerLatRad));

  return {
    west: minLon - lonBuffer,
    east: maxLon + lonBuffer,
    south: minLat - latBuffer,
    north: maxLat + latBuffer,
  };
}

function splitBboxInto4(bbox) {
  const midLon = (bbox.west + bbox.east) / 2;
  const midLat = (bbox.south + bbox.north) / 2;
  return [
    { west: bbox.west, east: midLon, south: bbox.south, north: midLat },
    { west: midLon, east: bbox.east, south: bbox.south, north: midLat },
    { west: bbox.west, east: midLon, south: midLat, north: bbox.north },
    { west: midLon, east: bbox.east, south: midLat, north: bbox.north },
  ];
}

// SPARQLのクエリ本文で共通する部分（bbox指定・sitelinks・記事存在・Categoryページ除外・ja label）
function boxQueryCommonPattern(bbox) {
  return `
      SERVICE wikibase:box {
        ?item wdt:P625 ?coordinate.
        bd:serviceParam wikibase:cornerWest "Point(${bbox.west} ${bbox.south})"^^geo:wktLiteral;
          wikibase:cornerEast "Point(${bbox.east} ${bbox.north})"^^geo:wktLiteral.
      }
      ?item wikibase:sitelinks ?sitelinks.
      ?article schema:about ?item;
        schema:isPartOf <https://ja.wikipedia.org/>.
      FILTER NOT EXISTS {
        ?item wdt:P31 ?anyClass.
        ?anyClass rdfs:label ?anyClassLabel.
        FILTER (LANG(?anyClassLabel) = "en" && STRSTARTS(?anyClassLabel, "Category:"))
      }
      ?item rdfs:label ?itemLabel.
      FILTER (LANG(?itemLabel) = "ja")
      OPTIONAL { ?item wdt:P18 ?image. }
      OPTIONAL { ?item wdt:P31 ?instanceOf. }
      OPTIONAL {
        ?item wdt:P131 ?loc1.
        ?loc1 rdfs:label ?loc1Label. FILTER(LANG(?loc1Label) = "ja")
      }
  `;
}

const QUERY_PREFIXES = `
    PREFIX bd: <http://www.bigdata.com/rdf#>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX schema: <http://schema.org/>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX wd: <http://www.wikidata.org/entity/>
`;

/**
 * 実際に採用するスポット一覧を取得するクエリ（本番用）。
 *
 * ?coordinate/?image/?article/?instanceOfはWikidata上で多値になりうるため、
 * GROUP BYで?itemに集約しGROUP_CONCATで全候補を持たせる。値の採用（座標1件・
 * 画像1件への決定）はSPARQL側のSAMPLE()（非決定的）ではなく、パース後にJS側で
 * 決定的なルール（緯度→経度昇順、画像URL文字列昇順）で行う。同じ入力から
 * 必ず同じ出力を得るため（ビルドのたびに採用座標がぶれるとdiffが汚れる問題の対策）。
 *
 * 除外は「除外クラスに該当し、かつ守護クラスに該当しない」場合のみ行う
 * （protected_classesが除外に優先する）。ビルド時ガードテストはクラス階層同士の
 * 静的な矛盾（発電所×発電用ダム等）しか検出できず、個別インスタンスが除外クラスと
 * 守護クラスを両方持つ実データ側の混在（実測: 富山県で「砂子坂道場」が仏教寺院＝守護
 * かつ日本の城経由で行政区画＝除外に該当、「富崎千里古墳群」が古墳＝守護かつ
 * 考古学＝除外に該当、計7件）は検出できない。この優先順位により、そうした
 * インスタンス単位の混在があっても守護クラス側が自動的に生き残る。
 */
function buildBoxQuery(bbox) {
  const individualOverrideClause =
    individualOverrideQids.length > 0 ? `|| ?item IN (${individualOverrideValues})` : '';
  return `
    ${QUERY_PREFIXES}
    SELECT ?item ?itemLabel ?sitelinks
      (GROUP_CONCAT(DISTINCT ?coordinate; separator="|") AS ?coordinates)
      (GROUP_CONCAT(DISTINCT ?image; separator="|") AS ?images)
      (GROUP_CONCAT(DISTINCT ?article; separator="|") AS ?articles)
      (GROUP_CONCAT(DISTINCT ?instanceOf; separator="|") AS ?instanceOfs)
      (GROUP_CONCAT(DISTINCT ?loc1Label; separator="|") AS ?loc1Labels)
    WHERE {
      ${boxQueryCommonPattern(bbox)}
      FILTER (
        !EXISTS {
          ?item wdt:P31/wdt:P279* ?excludedType.
          VALUES ?excludedType { ${excludedClassQids} }
        }
        ||
        EXISTS {
          ?item wdt:P31/wdt:P279* ?protectedType.
          VALUES ?protectedType { ${protectedClassQids} }
        }
        ${individualOverrideClause}
      )
    }
    GROUP BY ?item ?itemLabel ?sitelinks
  `;
}

/**
 * 除外集計・ガード検証ログ用に「本来なら除外されたはずの項目」を取得するクエリ。
 * buildBoxQuery()とeligibility条件（bbox・sitelinks・記事存在・Categoryページ除外）は
 * 完全に揃え、クラス除外条件だけをNOT EXISTS→EXISTSに反転する。守護クラス・個別許可に
 * 該当するものはbuildBoxQuery()側で既に採用（kept）されているため、ここでは除外する
 * （kept/excludedが互いに排他的な集合になるようにするため）。
 * どの除外指定QIDにマッチしたかもGROUP_CONCATで持たせ、除外理由の内訳を出せるようにする。
 *
 * suspiciousOnly: 「観光地らしいのに除外されている疑いが強い」項目だけに絞る追加条件
 * （記事＋画像＋sitelinks>=3）。駅・行政区画・大学等の具体的サブクラス
 * （config: suspicious_exclusion_noise_filter）は意図通り除外されているだけで
 * ノイズになるため、ここでは絞り込まずJS側（filterOutKnownNoise）でノイズ除去前後の
 * 件数を両方ログに残す。
 */
function buildExcludedItemsQuery(bbox, { suspiciousOnly = false } = {}) {
  const individualOverrideExclusion =
    individualOverrideQids.length > 0
      ? `FILTER (?item NOT IN (${individualOverrideValues}))`
      : '';
  const suspiciousFilter = suspiciousOnly
    ? `
      FILTER EXISTS { ?item wdt:P18 ?anyImage. }
      FILTER (?sitelinks >= 3)
    `
    : '';
  return `
    ${QUERY_PREFIXES}
    SELECT ?item ?itemLabel ?sitelinks
      (GROUP_CONCAT(DISTINCT ?instanceOf; separator="|") AS ?instanceOfs)
      (GROUP_CONCAT(DISTINCT ?excludedType; separator="|") AS ?matchedExcludedTypes)
    WHERE {
      ${boxQueryCommonPattern(bbox)}
      ?item wdt:P31/wdt:P279* ?excludedType.
      VALUES ?excludedType { ${excludedClassQids} }
      FILTER NOT EXISTS {
        ?item wdt:P31/wdt:P279* ?protectedType.
        VALUES ?protectedType { ${protectedClassQids} }
      }
      ${individualOverrideExclusion}
      ${suspiciousFilter}
    }
    GROUP BY ?item ?itemLabel ?sitelinks
  `;
}

function splitConcat(value) {
  return value ? value.split('|').filter(Boolean) : [];
}

function qidFromUri(uri) {
  return uri.split('/').pop();
}

/**
 * GROUP_CONCATで集約された座標候補（複数ありうる）を、重複を除いたうえで
 * 緯度→経度の昇順に決定的な順序で並べて返す（順序規則そのものに意味はないが、
 * 同じ入力に対して常に同じ順序を得ることが目的）。
 *
 * 【2026-10-07修正】以前は「1件だけ選ぶ」pickCoordinateDeterministic()だったが、
 * これが実害のある誤りだった。常願寺川・小矢部川・黒部川（いずれも川。源流側と
 * 河口側で2つのP625座標を持つ）が、ビルドによって検索結果から消えたり戻ったり
 * する不具合をMinamiさんが公開ページで発見。原因を確認したところ：
 * - WDQSのwikibase:box serviceは「bboxに入っている座標」だけを返すSERVICEのため、
 *   bbox全体を1回のクエリで問い合わせたときは両座標が返るが、応答が遅く
 *   4分割（以降再帰的に分割）されたときは、2つの座標が別々の分割領域に
 *   振り分けられ、各分割クエリはそれぞれ自分の持つ1座標だけを返す
 * - 分割結果をマージする際（splitAndMerge、Mapへの上書き）、同じQIDの項目は
 *   「最後に処理された分割領域の1座標だけ」を持つ状態で上書きされる
 * - どちらの座標が最終的に残るかは、分割が発生するかどうか（WDQSの応答時間、
 *   実行ごとに揺れる）と、発生した場合の分割の深さに依存する＝実行ごとに違う
 *   座標が選ばれうる
 * - 選ばれた座標が「停留所から3km以内に何もない側」（例：川の源流側）だと、
 *   buildStopSpotsFromRegionItems()がどの停留所にも紐づけられず、
 *   その項目はspots-by-station.jsonから完全に消える
 * 「1件だけ選ぶ」設計自体が誤りだったため、全座標を保持する方式に変更した
 * （呼び出し側のbuildStopSpotsFromRegionItems()が、停留所ごとに全座標を見て
 * 一番近いものを使う。CLAUDE.md「座標が複数ある項目は、すべての座標で駅との
 * 距離を見る」参照）。
 */
function parseAllCoordinatesDeterministic(coordinateStrings) {
  const parsed = [];
  const seen = new Set();
  for (const value of coordinateStrings) {
    // QLever は "POINT(…)"（大文字）で返すため、大文字・小文字を区別しない（【85】）
    const match = value.match(/Point\(([^ ]+) ([^ ]+)\)/i);
    if (!match) continue;
    const longitude = parseFloat(match[1]);
    const latitude = parseFloat(match[2]);
    const key = `${latitude},${longitude}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parsed.push({ latitude, longitude });
  }
  parsed.sort((a, b) => a.latitude - b.latitude || a.longitude - b.longitude);
  return parsed;
}

/**
 * GROUP_CONCATで集約された画像候補（複数ありうる）から、決定的に1件を選ぶ。
 * 問題画像（位置図・汎用アイコン等）を除いた上で、画像URL文字列の昇順で
 * 先頭を採用する（実測: 富山県のクロスランドおやべが画像3枚を持っていた）。
 */
function pickImageDeterministic(imageStrings) {
  const candidates = imageStrings.filter((url) => !isProblematicImage(url)).sort();
  return candidates.length > 0 ? candidates[0] : null;
}

/**
 * bboxクエリの結果（?itemでGROUP BY済み、多値プロパティはGROUP_CONCAT済み）をパースする。
 */
function parseBoxResultItems(bindings) {
  const items = [];
  for (const binding of bindings) {
    const qid = qidFromUri(binding.item.value);
    const coordinates = parseAllCoordinatesDeterministic(splitConcat(binding.coordinates?.value));
    const image = pickImageDeterministic(splitConcat(binding.images?.value));
    const articles = splitConcat(binding.articles?.value).sort();
    const instanceOfQids = splitConcat(binding.instanceOfs?.value).map(qidFromUri);
    const loc1Labels = splitConcat(binding.loc1Labels?.value);

    items.push({
      id: qid,
      name: binding.itemLabel?.value || '（名称不明）',
      wikidata_url: binding.item.value,
      wikipedia_url: articles.length > 0 ? articles[0] : null,
      image,
      sitelinks: binding.sitelinks?.value ? parseInt(binding.sitelinks.value, 10) : null,
      instanceOfQids,
      loc1Labels,
      loc2Labels: [], // resolveUnresolvedPrefecturesViaFollowUp() が後追いで埋める
      // 【2026-10-07】複数の座標をすべて保持する（上のparseAllCoordinatesDeterministic参照）。
      // latitude/longitudeは「代表点」（先頭=緯度最小）として一部の処理（bboxの範囲内判定の
      // フォールバック等）のために残すが、駅との距離計算にはcoordinates全体を使うこと。
      coordinates,
      latitude: coordinates.length > 0 ? coordinates[0].latitude : null,
      longitude: coordinates.length > 0 ? coordinates[0].longitude : null,
    });
  }
  return items;
}

/**
 * buildExcludedItemsQuery()の結果（除外ログ・ガード検証用）をパースする。
 */
function parseExcludedItems(bindings) {
  return bindings.map((binding) => ({
    id: qidFromUri(binding.item.value),
    name: binding.itemLabel?.value || '（名称不明）',
    sitelinks: binding.sitelinks?.value ? parseInt(binding.sitelinks.value, 10) : null,
    instanceOfQids: [...new Set(splitConcat(binding.instanceOfs?.value).map(qidFromUri))],
    matchedExcludedQids: [...new Set(splitConcat(binding.matchedExcludedTypes?.value).map(qidFromUri))],
  }));
}

/**
 * 1回分のbboxクエリをリトライ付きで実行する。
 * タイムアウト/5xxはリトライ対象。リトライを使い切っても失敗した場合は ok:false を返す
 * （呼び出し側で分割にエスカレーションする）。
 */
// ───── 【85】QLever で範囲の項目を取り、採用・除外を JS で分ける ─────
// buildBoxQuery()・buildExcludedItemsQuery() と同じ決まりを、QLever で速く動く小さな問い合わせに分けて組み立てる：
//   ① 範囲の項目（座標が範囲内・日本語版の記事・日本語の名前・sitelinks）
//   ② その項目の写真・P31・P131の名前
//   ③ 除外クラスに当たるか（どの除外クラスか）④ 守護クラスに当たるか ⑤ P31 が「Category:」のクラスか
// 採用＝⑤でなく、③に当たらないか④に当たるか個別許可。除外＝⑤でなく、③に当たり④に当たらず個別許可でない。
// 1つの大きな問い合わせにすると QLever は「?anyClass の並べ替え」で時間切れになった（2026-12-24、日比谷の範囲）。
const QLEVER_VALUES_BATCH = 1500;
const qleverBoxCache = new Map();
const QLEVER_PREFIXES = `
    PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
    PREFIX wdt: <http://www.wikidata.org/prop/direct/>
    PREFIX wikibase: <http://wikiba.se/ontology#>
    PREFIX schema: <http://schema.org/>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX wd: <http://www.wikidata.org/entity/>
`;
const individualOverrideQidSet = new Set(individualOverrideQids);
// P31 のクラス → { excluded: 当たる除外クラスの IRI の集合, protected: 守護クラスに当たるか, category: 英語名が「Category:」か }
const qleverClassCache = new Map();
const QLEVER_CLASS_BATCH = 2000;

async function qleverClassifyClasses(classQids) {
  const todo = classQids.filter((c) => !qleverClassCache.has(c));
  let slowestMs = 0;
  for (let i = 0; i < todo.length; i += QLEVER_CLASS_BATCH) {
    const chunk = todo.slice(i, i + QLEVER_CLASS_BATCH);
    const values = chunk.map((q) => `wd:${q}`).join(' ');
    const found = new Map(chunk.map((c) => [c, { excluded: new Set(), protected: false, category: false }]));
    const queries = {
      excluded: `${QLEVER_PREFIXES}
        SELECT DISTINCT ?c ?t WHERE { VALUES ?c { ${values} } VALUES ?t { ${excludedClassQids} } ?c wdt:P279* ?t. }`,
      protected: `${QLEVER_PREFIXES}
        SELECT DISTINCT ?c WHERE { VALUES ?c { ${values} } VALUES ?t { ${protectedClassQids} } ?c wdt:P279* ?t. }`,
      category: `${QLEVER_PREFIXES}
        SELECT DISTINCT ?c WHERE { VALUES ?c { ${values} } ?c rdfs:label ?l.
          FILTER (LANG(?l) = "en" && STRSTARTS(?l, "Category:")) }`,
    };
    for (const [name, query] of Object.entries(queries)) {
      const r = await qleverQuery(query);
      if (!r.ok) return { ok: false, reason: `${r.reason}（クラスの判定 ${name}）` };
      slowestMs = Math.max(slowestMs, r.elapsedMs);
      for (const b of r.bindings) {
        const info = found.get(qidFromUri(b.c.value));
        if (!info) continue;
        if (name === 'excluded') info.excluded.add(b.t.value);
        else if (name === 'protected') info.protected = true;
        else info.category = true;
      }
    }
    for (const [c, info] of found) qleverClassCache.set(c, info);
  }
  return { ok: true, elapsedMs: slowestMs };
}

function qleverClassifyBox(bbox) {
  const key = [bbox.west, bbox.east, bbox.south, bbox.north].join(',');
  if (!qleverBoxCache.has(key)) qleverBoxCache.set(key, qleverClassifyBoxUncached(bbox));
  return qleverBoxCache.get(key);
}

async function qleverClassifyBoxUncached(bbox) {
  const a = await qleverQuery(`${QLEVER_PREFIXES}
    SELECT ?item ?itemLabel ?sitelinks
      (GROUP_CONCAT(DISTINCT STR(?coordinate); separator="|") AS ?coordinates)
      (GROUP_CONCAT(DISTINCT STR(?article); separator="|") AS ?articles)
    WHERE {
      ?item wdt:P625 ?coordinate.
      FILTER (geof:longitude(?coordinate) >= ${bbox.west} && geof:longitude(?coordinate) <= ${bbox.east} &&
              geof:latitude(?coordinate) >= ${bbox.south} && geof:latitude(?coordinate) <= ${bbox.north})
      ?article schema:about ?item; schema:isPartOf <https://ja.wikipedia.org/>.
      ?item wikibase:sitelinks ?sitelinks.
      ?item rdfs:label ?itemLabel. FILTER (LANG(?itemLabel) = "ja")
    }
    GROUP BY ?item ?itemLabel ?sitelinks`);
  if (!a.ok) return { ok: false, reason: a.reason };
  let slowestMs = a.elapsedMs;
  const base = a.bindings;
  const ids = [...new Set(base.map((b) => qidFromUri(b.item.value)))];
  const details = new Map();
  for (let i = 0; i < ids.length; i += QLEVER_VALUES_BATCH) {
    const values = ids.slice(i, i + QLEVER_VALUES_BATCH).map((q) => `wd:${q}`).join(' ');
    const r = await qleverQuery(`${QLEVER_PREFIXES}
        SELECT ?item
          (GROUP_CONCAT(DISTINCT STR(?image); separator="|") AS ?images)
          (GROUP_CONCAT(DISTINCT STR(?instanceOf); separator="|") AS ?instanceOfs)
          (GROUP_CONCAT(DISTINCT STR(?loc1Label); separator="|") AS ?loc1Labels)
        WHERE { VALUES ?item { ${values} }
          OPTIONAL { ?item wdt:P18 ?image. }
          OPTIONAL { ?item wdt:P31 ?instanceOf. }
          OPTIONAL { ?item wdt:P131 ?loc1. ?loc1 rdfs:label ?loc1Label. FILTER(LANG(?loc1Label) = "ja") }
        } GROUP BY ?item`);
    if (!r.ok) return { ok: false, reason: `${r.reason}（details）` };
    slowestMs = Math.max(slowestMs, r.elapsedMs);
    for (const b of r.bindings) details.set(qidFromUri(b.item.value), b);
  }
  // 「項目 wdt:P31/wdt:P279* クラス」は「項目の P31 のどれかが wdt:P279* でクラスにつながる」と同じ。
  // QLever の1時間あたりの枠（600秒）に収めるため、項目ごとではなく P31 のクラスごとに1回だけ判定して覚える。
  const classes = new Set();
  for (const d of details.values()) for (const c of splitConcat(d.instanceOfs?.value)) classes.add(qidFromUri(c));
  const r2 = await qleverClassifyClasses([...classes]);
  if (!r2.ok) return { ok: false, reason: r2.reason };
  slowestMs = Math.max(slowestMs, r2.elapsedMs);
  const excludedMatches = new Map();
  const protectedSet = new Set();
  const categorySet = new Set();
  for (const qid of ids) {
    for (const c of splitConcat(details.get(qid)?.instanceOfs?.value).map(qidFromUri)) {
      const info = qleverClassCache.get(c);
      if (!info) continue;
      if (info.excluded.size > 0) {
        if (!excludedMatches.has(qid)) excludedMatches.set(qid, new Set());
        for (const t of info.excluded) excludedMatches.get(qid).add(t);
      }
      if (info.protected) protectedSet.add(qid);
      if (info.category) categorySet.add(qid);
    }
  }

  const keptBindings = [];
  const excludedBindings = [];
  const suspiciousBindings = [];
  for (const row of base) {
    const qid = qidFromUri(row.item.value);
    if (categorySet.has(qid)) continue;
    const d = details.get(qid) || {};
    const isExcluded = excludedMatches.has(qid);
    const isProtected = protectedSet.has(qid);
    const isOverride = individualOverrideQidSet.has(qid);
    const binding = {
      item: row.item,
      itemLabel: row.itemLabel,
      sitelinks: row.sitelinks,
      coordinates: row.coordinates,
      articles: row.articles,
      images: d.images,
      instanceOfs: d.instanceOfs,
      loc1Labels: d.loc1Labels,
    };
    if (!isExcluded || isProtected || isOverride) {
      keptBindings.push(binding);
      continue;
    }
    const exBinding = { ...binding, matchedExcludedTypes: { value: [...excludedMatches.get(qid)].join('|') } };
    excludedBindings.push(exBinding);
    const sitelinks = row.sitelinks?.value ? parseInt(row.sitelinks.value, 10) : 0;
    if (d.images?.value && sitelinks >= 3) suspiciousBindings.push(exBinding);
  }
  return {
    ok: true,
    elapsedMs: slowestMs,
    kept: parseBoxResultItems(keptBindings),
    excluded: parseExcludedItems(excludedBindings),
    suspicious: parseExcludedItems(suspiciousBindings),
  };
}

async function fetchBoxQueryWithRetry(bbox) {
  if (sparqlBackend === 'qlever') {
    const r = await qleverClassifyBox(bbox);
    return r.ok ? { ok: true, elapsedMs: r.elapsedMs, items: r.kept } : { ok: false, reason: r.reason };
  }
  for (let attempt = 0; attempt <= BOX_QUERY_MAX_RETRIES; attempt += 1) {
    const query = buildBoxQuery(bbox);
    const params = new URLSearchParams({ query, format: 'json' });
    const url = `${WIKIDATA_SPARQL}?${params}`;
    const t0 = Date.now();
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/sparql-results+json',
          'User-Agent': WIKIDATA_USER_AGENT,
        },
        signal: AbortSignal.timeout(BOX_QUERY_TIMEOUT_MS),
      });
      const bodyText = await response.text();
      const elapsedMs = Date.now() - t0;
      const retryableStatus = [429, 500, 502, 503, 504].includes(response.status);
      if (response.ok) {
        const data = JSON.parse(bodyText);
        return { ok: true, elapsedMs, items: parseBoxResultItems(data.results?.bindings || []) };
      }
      if (!retryableStatus || attempt === BOX_QUERY_MAX_RETRIES) {
        return { ok: false, reason: `HTTP ${response.status}` };
      }
      console.warn(
        `    ⚠️  WDQS ${response.status}（${BOX_QUERY_RETRY_BACKOFF_MS[attempt]}ms 待機後にリトライ ${attempt + 1}/${BOX_QUERY_MAX_RETRIES}）`
      );
      await sleep(BOX_QUERY_RETRY_BACKOFF_MS[attempt]);
    } catch (error) {
      if (attempt === BOX_QUERY_MAX_RETRIES) {
        return { ok: false, reason: error.message };
      }
      console.warn(
        `    ⚠️  WDQS ${error.name}（${BOX_QUERY_RETRY_BACKOFF_MS[attempt]}ms 待機後にリトライ ${attempt + 1}/${BOX_QUERY_MAX_RETRIES}）: ${error.message}`
      );
      await sleep(BOX_QUERY_RETRY_BACKOFF_MS[attempt]);
    }
  }
  return { ok: false, reason: 'unreachable' };
}

let guardsVerified = false;

/**
 * ビルド時ガードテスト。excluded_classes.qidsの各QIDについて、
 * protected_classes.qidsのいずれかがそのP279*下位クラスになっていないかを検証する。
 * 1件でも該当すればビルドを停止する（発電所×発電用ダムのような、除外リストへの
 * 追加が意図せず観光資源を巻き込む事故を機械的に防ぐ）。プロセス内で一度だけ実行する。
 */
export async function verifyExclusionGuards() {
  if (guardsVerified) return;

  const excludedQids = spotConfig.excluded_classes.qids;
  const protectedQids = spotConfig.protected_classes?.qids || [];
  if (protectedQids.length === 0) {
    console.warn('⚠️  protected_classes が空のため、ガードテストをスキップします');
    guardsVerified = true;
    return;
  }
  const protectedValues = protectedQids.map((q) => `wd:${q}`).join(' ');

  console.log(`🛡️  ガードテスト実行中... (除外QID${excludedQids.length}件 × 守護QID${protectedQids.length}件)`);
  const GUARD_QUERY_MAX_RETRIES = 3;
  const conflicts = [];
  // 【85】QLever では、除外クラスごとの165回を1回の問い合わせにまとめる（同じ組み合わせを一度に聞くだけ。
  // QLever の1時間あたりの枠を、ガードテストだけで使い切らないため）
  if (sparqlBackend === 'qlever') {
    const r = await qleverQuery(`
      PREFIX wdt: <http://www.wikidata.org/prop/direct/>
      PREFIX wd: <http://www.wikidata.org/entity/>
      SELECT DISTINCT ?guard ?ex WHERE {
        VALUES ?guard { ${protectedValues} }
        VALUES ?ex { ${excludedQids.map((q) => `wd:${q}`).join(' ')} }
        ?guard wdt:P279* ?ex.
      }`);
    if (!r.ok) throw new Error(`ガードテストのクエリに失敗しました（QLever）: ${r.reason}`);
    for (const b of r.bindings) conflicts.push({ excludedQid: qidFromUri(b.ex.value), guardQid: qidFromUri(b.guard.value) });
  }
  for (const excludedQid of sparqlBackend === 'qlever' ? [] : excludedQids) {
    const query = `
      PREFIX wdt: <http://www.wikidata.org/prop/direct/>
      PREFIX wd: <http://www.wikidata.org/entity/>
      SELECT ?guard WHERE {
        VALUES ?guard { ${protectedValues} }
        ?guard wdt:P279* wd:${excludedQid}.
      }
    `;
    const params = new URLSearchParams({ query, format: 'json' });

    let data = null;
    if (sparqlBackend === 'qlever') {
      const r = await qleverQuery(query);
      if (!r.ok) throw new Error(`ガードテストのクエリに失敗しました（QLever）: ${r.reason}（excludedQid=${excludedQid}）`);
      data = { results: { bindings: r.bindings } };
    }
    for (let attempt = 0; !data && attempt <= GUARD_QUERY_MAX_RETRIES; attempt += 1) {
      try {
        const response = await fetch(`${WIKIDATA_SPARQL}?${params}`, {
          headers: { Accept: 'application/sparql-results+json', 'User-Agent': WIKIDATA_USER_AGENT },
          signal: AbortSignal.timeout(30000),
        });
        if (response.ok) {
          data = await response.json();
          break;
        }
        if (attempt === GUARD_QUERY_MAX_RETRIES) {
          throw new Error(`ガードテストのクエリに失敗しました: HTTP ${response.status}（excludedQid=${excludedQid}）`);
        }
      } catch (error) {
        if (attempt === GUARD_QUERY_MAX_RETRIES) {
          throw new Error(`ガードテストのクエリに失敗しました: ${error.message}（excludedQid=${excludedQid}）`);
        }
        console.warn(`   ⚠️  ガードテスト ${error.message}（${excludedQid}）: リトライ ${attempt + 1}/${GUARD_QUERY_MAX_RETRIES}`);
        await sleep(3000 * (attempt + 1));
      }
    }
    for (const binding of data.results.bindings) {
      conflicts.push({ excludedQid, guardQid: qidFromUri(binding.guard.value) });
    }
    await sleep(300); // WDQSへの配慮
  }

  // lintのベースラインと同じ考え方: 承認済み（config: guard_test_approved_conflicts）の
  // 組み合わせは情報ログのみで続行し、未承認の新規衝突だけをエラーで停止する。
  // 承認の前提は「除外優先ルール（除外クラスに該当し、かつ守護クラスに該当しない
  // 場合のみ除外）によりデータ上は守護クラス側が保護される」ことなので、
  // そのルール自体を変更する場合はguard_test_approved_conflictsを全件再検証すること。
  const approvedSet = new Set(guardTestApprovedConflicts.map((c) => `${c.excludedQid}|${c.protectedQid}`));
  const approved = conflicts.filter((c) => approvedSet.has(`${c.excludedQid}|${c.guardQid}`));
  const unapproved = conflicts.filter((c) => !approvedSet.has(`${c.excludedQid}|${c.guardQid}`));

  if (approved.length > 0) {
    console.log(`ℹ️  承認済みの既知の衝突（除外優先ルールで保護済み、続行）: ${approved.length}件`);
    for (const c of approved) {
      const reason = guardTestApprovedConflicts.find(
        (e) => e.excludedQid === c.excludedQid && e.protectedQid === c.guardQid
      )?.reason;
      console.log(`     除外QID ${c.excludedQid} × 守護QID ${c.guardQid}: ${reason || '(理由未記載)'}`);
    }
  }

  if (unapproved.length > 0) {
    const detail = unapproved
      .map((c) => `  除外QID ${c.excludedQid} が守護QID ${c.guardQid} の上位クラスです（未承認の新規衝突）`)
      .join('\n');
    throw new Error(
      `【ガードテスト失敗】除外リストが守護リストと衝突しています:\n${detail}\n` +
        `除外優先ルールで保護される前提が成り立つなら、config/spot-config.jsonのguard_test_approved_conflictsに理由を添えて追加してください。`
    );
  }
  console.log(`✅ ガードテスト通過（新規の未承認衝突なし）`);
  guardsVerified = true;
}

async function fetchExcludedItemsQueryOnce(bbox, suspiciousOnly) {
  if (sparqlBackend === 'qlever') {
    const r = await qleverClassifyBox(bbox);
    return r.ok
      ? { ok: true, elapsedMs: r.elapsedMs, items: suspiciousOnly ? r.suspicious : r.excluded }
      : { ok: false, reason: r.reason };
  }
  const query = buildExcludedItemsQuery(bbox, { suspiciousOnly });
  const params = new URLSearchParams({ query, format: 'json' });
  const t0 = Date.now();
  const response = await fetch(`${WIKIDATA_SPARQL}?${params}`, {
    headers: { Accept: 'application/sparql-results+json', 'User-Agent': WIKIDATA_USER_AGENT },
    signal: AbortSignal.timeout(BOX_QUERY_TIMEOUT_MS),
  });
  const elapsedMs = Date.now() - t0;
  if (!response.ok) {
    return { ok: false, elapsedMs, reason: `HTTP ${response.status}` };
  }
  const data = await response.json();
  return { ok: true, elapsedMs, items: parseExcludedItems(data.results?.bindings || []) };
}

/**
 * 除外統計・ガード実行時チェック用に「本来なら除外されたはずの項目」を取得する。
 *
 * 【背景】除外セットは母集団全体から観光地候補だけを除いた「残り全部」であるため、
 * 採用セットよりずっと大きく重くなりうる（実測: 富山県で採用セット1,081件は21秒で
 * 完了する一方、除外セットは単純取得で504タイムアウトした）。ログ専用機能だが、
 * 採用セット取得と同じ適応的分割ロジック（40秒超で予防的分割、失敗したら分割して
 * 再試行、最大深度で諦める）を流用して安全に取得する。この関数はログ専用のため、
 * 上位階層からのフォールバック（itemsWithinBbox）は行わず、諦めた範囲は単に
 * 欠落として警告するだけに留める（本体データには一切影響しない）。
 */
export async function fetchExcludedItemsForLogging(bbox, { depth = 0, suspiciousOnly = false, label = '除外ログ用クエリ', gaps = null, maxDepth = maxSplitDepth } = {}) {
  let result;
  try {
    result = await fetchExcludedItemsQueryOnce(bbox, suspiciousOnly);
  } catch (error) {
    result = { ok: false, reason: error.message };
  }

  if (result.ok && result.elapsedMs <= SLOW_RESPONSE_THRESHOLD_MS) {
    return result.items;
  }

  if (depth >= maxDepth) {
    console.warn(
      `   ⚠️  ${label}: 最大分割深度に到達、この範囲は統計から欠落します（${result.ok ? result.elapsedMs + 'ms' : result.reason}）`
    );
    // 【81】取れなかった範囲を呼び出し元へ返す（誤除外チェックの欠落を、公開の前に取り直すため）。
    // 40秒超でも取れた範囲は欠落ではないため数えない。
    if (!result.ok && gaps) gaps.push({ bbox, reason: result.reason });
    return result.ok ? result.items : [];
  }

  if (result.ok) {
    console.warn(`   🐢 ${label}: ${result.elapsedMs}ms（40秒超）→ 予防的に4分割`);
  } else {
    console.warn(`   🔀 ${label}: ${result.reason} → 4分割して再試行`);
  }
  const quads = splitBboxInto4(bbox);
  const merged = new Map();
  for (let i = 0; i < quads.length; i += 1) {
    const items = await fetchExcludedItemsForLogging(quads[i], { depth: depth + 1, suspiciousOnly, label, gaps, maxDepth });
    for (const item of items) merged.set(item.id, item);
    if (i < quads.length - 1) await sleep(SIBLING_QUERY_INTERVAL_MS);
  }
  return Array.from(merged.values());
}

/**
 * 除外前後の件数・QIDごとの内訳・ランダムサンプル・守護QIDの生存件数をログ出力し、
 * 守護対象クラスが除外セットに紛れ込んでいないかを検証する（違反時はビルドを停止する）。
 */
export function logExclusionStats(keptItems, excludedItems, label) {
  const protectedQids = spotConfig.protected_classes?.qids || [];
  const beforeCount = keptItems.length + excludedItems.length;
  const afterCount = keptItems.length;

  console.log(`\n📊 [${label}] 除外統計`);
  console.log(`   除外前: ${beforeCount}件 / 除外後: ${afterCount}件 / 除外: ${excludedItems.length}件`);

  const breakdown = new Map();
  for (const item of excludedItems) {
    for (const qid of item.matchedExcludedQids) {
      breakdown.set(qid, (breakdown.get(qid) || 0) + 1);
    }
  }
  console.log('   除外QIDごとの内訳:');
  for (const [qid, count] of [...breakdown.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`     ${qid}: ${count}件`);
  }

  const shuffled = [...excludedItems].sort(() => Math.random() - 0.5);
  console.log('   除外サンプル(最大20件):');
  for (const item of shuffled.slice(0, 20)) {
    console.log(`     - ${item.name} [${item.instanceOfQids.join(', ')}]`);
  }

  // 実行時ガード違反チェック：守護QIDを持つ項目が除外セットに含まれていないか
  const violations = excludedItems.filter((item) => item.instanceOfQids.some((qid) => protectedQids.includes(qid)));
  if (violations.length > 0) {
    const detail = violations
      .slice(0, 10)
      .map((v) => `${v.name}(${v.instanceOfQids.filter((q) => protectedQids.includes(q)).join(',')})`)
      .join(', ');
    throw new Error(
      `【実行時ガード違反】守護対象クラスの項目が除外セットに含まれています: ${violations.length}件（例: ${detail}）`
    );
  }

  console.log('   守護QIDの生存件数（除外後データ側）:');
  for (const qid of protectedQids) {
    const survived = keptItems.filter((item) => (item.instanceOfQids || []).includes(qid)).length;
    console.log(`     ${qid}: ${survived}件`);
  }
}

// 誤除外の疑いが強い項目（記事＋画像＋sitelinks>=3を満たすのに除外されている、かつ
// KNOWN_DOCUMENTED_NOISE_QIDSのノイズを除いた）の割合がこれを超えたら警告する
// （停止はしない）。
// 根拠: 富山県（守護リスト拡充・ノイズ除去済み）での実測は10/1210件=0.83%。
// このうち本当に見るべき誤除外（白川郷・東山ひがし・主計町・長町武家屋敷跡）は
// 4件で、残り6件は大学・インターチェンジ・体育館・戦闘等ノイズリスト未収録の
// 想定内バリエーション。県ごとの地域差（温泉地が多い県、史跡が多い県等）による
// 自然な変動を吸収しつつ、城バグ相当の系統的事故（ノイズ除去前の実測で約30%相当）
// を確実に検知できる水準として、実測値の2倍強にあたる2%を閾値とする。
const SUSPICIOUS_EXCLUSION_WARNING_RATIO = 0.02;

/**
 * 除外セットの中から「観光地らしいのに除外されている」疑いが強い項目を機械的に
 * 検出する（記事あり・画像あり・sitelinks>=3。学校/変電所/郵便局/小字はまず
 * 画像を持たないため、この条件を満たすのに除外されているなら誤除外の可能性が高い）。
 * 守護リストを事前に思いつく方式には限界がある（城の発見は偶然ログを見ただけだった）
 * ため、逆方向から機械的に炙り出す常設チェックとして毎ビルドで実行する。
 * エラーでは止めない（全国展開後は県ごとに温泉旅館等が数件引っかかるのは正常）。
 */
/**
 * suspicious_exclusion_noise_filter（config）に該当する項目を取り除く。
 * item自身のP31がノイズQIDのいずれかと一致する場合に取り除く（駅・行政区画・
 * 大学等、意図通り除外されているが記事が充実しているために検出器へ混入する項目）。
 */
function filterOutKnownNoise(items) {
  return items.filter((item) => !item.instanceOfQids.some((qid) => noiseFilterQidSet.has(qid)));
}

export async function checkSuspiciousExclusions(bbox, label, keptCount, { gaps = null } = {}) {
  const rawSuspiciousItems = await fetchExcludedItemsForLogging(bbox, {
    suspiciousOnly: true,
    label: `${label} 誤除外チェック`,
    gaps,
  });
  const suspiciousItems = filterOutKnownNoise(rawSuspiciousItems);

  // レビュー済みで「除外が正しい」と判断済みのQID（suspicious_exclusion_confirmed_qids）は
  // 閾値判定の分子から除く。分母（keptCount）はそのままにする。確認済みのものまで
  // 毎回同じ警告を出し続けると、警告に慣れて本当に新しい誤除外を見逃すため。
  const confirmed = suspiciousItems.filter((item) => suspiciousConfirmedQidSet.has(item.id));
  const unconfirmed = suspiciousItems.filter((item) => !suspiciousConfirmedQidSet.has(item.id));
  const ratio = keptCount > 0 ? unconfirmed.length / keptCount : 0;

  console.log(
    `\n🔍 [${label}] 誤除外疑いチェック: ノイズ除去前${rawSuspiciousItems.length}件 → 除去後${suspiciousItems.length}件` +
      `（抑制${rawSuspiciousItems.length - suspiciousItems.length}件、うち確認済み${confirmed.length}件、未確認${unconfirmed.length}件、` +
      `採用セット比（未確認分のみ）${(ratio * 100).toFixed(1)}%、閾値${(SUSPICIOUS_EXCLUSION_WARNING_RATIO * 100).toFixed(1)}%）`
  );
  if (ratio > SUSPICIOUS_EXCLUSION_WARNING_RATIO) {
    const breakdown = new Map();
    for (const item of unconfirmed) {
      for (const qid of item.instanceOfQids) breakdown.set(qid, (breakdown.get(qid) || 0) + 1);
    }
    const top = [...breakdown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    console.warn(
      `   ⚠️  誤除外の疑いがある項目（未確認分）が閾値を超えています。除外リストの見直しを検討してください。`
    );
    console.warn(`   上位P31候補: ${top.map(([qid, count]) => `${qid}:${count}件`).join(', ')}`);
  }
  return suspiciousItems;
}

/**
 * 上位階層で取得済みの（低速でも成功した）結果から、指定bboxに収まる項目だけを抜き出す。
 * 子範囲が最終的に失敗した際のフォールバックに使う（再クエリ不要でデータ欠損を防ぐ）。
 * 【2026-10-07修正】座標を複数持つ項目（coordinates配列）は、どれか1つでもこのbboxに
 * 入っていれば対象に含める（単一のlatitude/longitude代表点だけで判定すると、
 * 代表点がこのbbox外にある場合に項目ごと取り落としてしまうため）。
 */
function itemsWithinBbox(items, bbox) {
  return items.filter((it) =>
    (it.coordinates && it.coordinates.length > 0 ? it.coordinates : [{ latitude: it.latitude, longitude: it.longitude }]).some(
      (c) =>
        c.latitude !== null &&
        c.longitude !== null &&
        c.longitude >= bbox.west &&
        c.longitude <= bbox.east &&
        c.latitude >= bbox.south &&
        c.latitude <= bbox.north
    )
  );
}

/**
 * 適応的分割つき地域一括取得。
 * 1) まず対象範囲をそのまま試す（内部でリトライ込み）
 * 2) 失敗（タイムアウト/5xx）、または成功はしたが40秒超（予防的分割）の場合は
 *    4分割して再帰的に再試行する
 * 3) MAX_SPLIT_DEPTH に達したら、上位階層の（低速でも成功した）結果があればそこから
 *    範囲を絞って採用し、なければ諦めて failLog に記録する
 */
export async function fetchRegionItemsAdaptive(bbox, options = {}) {
  const depth = options.depth || 0;
  const failLog = options.failLog || [];
  const label = options.label || 'region';
  // 直近の祖先で成功した（低速だったため分割に回された）結果。子が最終的に失敗した際の代替に使う。
  const fallbackItems = options.fallbackItems || null;

  const result = await fetchBoxQueryWithRetry(bbox);

  if (result.ok && result.elapsedMs <= SLOW_RESPONSE_THRESHOLD_MS) {
    console.log(`  ✅ ${label}（深さ${depth}）: ${result.items.length}件 (${result.elapsedMs}ms)`);
    return { items: result.items, failLog };
  }

  if (result.ok) {
    // 成功はしたが40秒超 → 安定性優先で予防的に分割（この結果は子の失敗時のフォールバックとして温存）
    if (depth >= maxSplitDepth) {
      console.warn(
        `  ⚠️  ${label}（深さ${depth}）: ${result.elapsedMs}ms（40秒超）だが最大分割深度のためこのまま採用`
      );
      return { items: result.items, failLog };
    }
    console.warn(
      `  🐢 ${label}（深さ${depth}）: 成功したが${result.elapsedMs}ms（40秒超）→ 予防的に4分割`
    );
    return splitAndMerge(bbox, depth, label, failLog, result.items);
  }

  // 失敗（タイムアウト/5xx、リトライも尽きた）
  if (depth >= maxSplitDepth) {
    failLog.push({ bbox, depth, reason: result.reason, recovered: Boolean(fallbackItems) });
    if (fallbackItems) {
      const recovered = itemsWithinBbox(fallbackItems, bbox);
      console.warn(
        `  ❌ ${label}（深さ${depth}）: 最大分割深度に到達 - ${result.reason} → 上位階層の結果から${recovered.length}件を代替採用`
      );
      return { items: recovered, failLog };
    }
    console.error(
      `  ❌ ${label}（深さ${depth}）: 最大分割深度に到達、諦め - ${result.reason}（代替データなし）`
    );
    return { items: [], failLog };
  }

  console.warn(`  🔀 ${label}（深さ${depth}）: ${result.reason} → 4分割して再試行`);
  return splitAndMerge(bbox, depth, label, failLog, fallbackItems);
}

/**
 * 分割統合の際、同じQIDが複数の分割領域に跨って出現した場合に座標を正しく
 * 合算する（重複排除・緯度→経度昇順で決定的に整列）。
 *
 * 【2026-10-07追加】座標を複数持つ項目（川等）は、分割された各領域の
 * wikibase:box serviceが「その領域内にある座標だけ」を返すため、項目の
 * 2座標が別々の領域に振り分けられると、各領域はそれぞれ自分の持つ1座標だけを
 * 持った状態でこの項目を返す。従来はmerged.set()で単純に上書きしていたため、
 * 最後に処理された領域の1座標だけが残り、もう一方の座標（＝停留所の近くに
 * あったかもしれない方）を静かに失っていた（常願寺川等が消えた直接の原因）。
 * ここで座標を合算することで、どの分割領域から来た結果でも全座標が残る。
 */
function mergeItemCoordinates(existing, incoming) {
  const combined = [...(existing.coordinates || []), ...(incoming.coordinates || [])];
  const seen = new Set();
  const deduped = [];
  for (const c of combined) {
    const key = `${c.latitude},${c.longitude}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
  }
  deduped.sort((a, b) => a.latitude - b.latitude || a.longitude - b.longitude);
  return {
    ...incoming,
    coordinates: deduped,
    latitude: deduped.length > 0 ? deduped[0].latitude : null,
    longitude: deduped.length > 0 ? deduped[0].longitude : null,
  };
}

async function splitAndMerge(bbox, depth, label, failLog, fallbackItems) {
  const quads = splitBboxInto4(bbox);
  const merged = new Map();
  for (let i = 0; i < quads.length; i += 1) {
    const { items } = await fetchRegionItemsAdaptive(quads[i], {
      depth: depth + 1,
      failLog,
      fallbackItems,
      label: `${label}-${depth}-${i}`,
    });
    for (const item of items) {
      const existing = merged.get(item.id);
      merged.set(item.id, existing ? mergeItemCoordinates(existing, item) : item);
    }
    if (i < quads.length - 1) await sleep(SIBLING_QUERY_INTERVAL_MS);
  }
  return { items: Array.from(merged.values()), failLog };
}

/**
 * 地域一括取得した結果から、停留所ごとの近傍スポット一覧をローカルで組み立てる。
 * old方式（wikibase:around）の searchSpotsAroundStation と同じ出力形状を再現する。
 *
 * 【2026-10-07修正】座標を複数持つ項目（川の源流/河口等）は、停留所ごとに
 * 全座標との距離を見て一番近いものを採用する（単一の代表点だけで判定すると、
 * 代表点が停留所から遠い側に当たった場合、実際には別の座標の近くに停留所が
 * あっても項目ごと紐づけを失ってしまうため）。採用した「一番近い座標」は
 * この停留所からの参照にそのまま持たせる（カードの距離表示・地図のピンが、
 * この停留所経由で見るときに正しい位置を指すようにするため）。
 */
export function buildStopSpotsFromRegionItems(stops, regionItems, radiusKm) {
  const spotsByStation = {};
  for (const stop of stops) {
    const nearby = [];
    for (const item of regionItems) {
      const coordinates = item.coordinates && item.coordinates.length > 0
        ? item.coordinates
        : (item.latitude !== null && item.longitude !== null ? [{ latitude: item.latitude, longitude: item.longitude }] : []);
      if (coordinates.length === 0) continue;

      let nearestDistance = Infinity;
      let nearestCoord = null;
      for (const coord of coordinates) {
        const distance = calculateDistance(stop.stop_lat, stop.stop_lon, coord.latitude, coord.longitude);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestCoord = coord;
        }
      }

      if (nearestDistance <= radiusKm) {
        nearby.push({ ...item, distance: nearestDistance, latitude: nearestCoord.latitude, longitude: nearestCoord.longitude });
      }
    }
    nearby.sort((a, b) => a.distance - b.distance);
    spotsByStation[stop.stop_id] = nearby;
  }
  return spotsByStation;
}

/**
 * 地域単位でスポット情報を生成するメイン処理。
 * 1. 停留所群からbboxを計算し、適応的分割つきで一括取得
 * 2. 停留所ごとの近傍判定をローカルで実施
 * 3. ユニークQIDごとに1回だけWikipedia/pageviews拡張（地域全体で重複排除）
 */
export async function generateSpotsForRegion(stops, options = {}) {
  await verifyExclusionGuards();

  const radiusKm = options.radiusKm ?? spotConfig.search_radius_km;
  const label = options.label || 'region';
  const spotDetailsCache = options.spotDetailsCache || {};

  console.log(`🌍 [${label}] bbox計算中... (${stops.length}停留所)`);
  const { kept: coreStops, excluded: outlierStops } = filterGeographicOutliers(stops);
  if (outlierStops.length > 0) {
    console.warn(
      `   ⚠️  他都道府県所在と判定して bbox 計算から除外: ${outlierStops.length}件（例: ${outlierStops.slice(0, 5).map((s) => s.stop_name).join(', ')}）`
    );
  }
  const bbox = computeBoundingBox(coreStops, radiusKm);
  console.log(
    `   bbox: lon[${bbox.west.toFixed(4)}, ${bbox.east.toFixed(4)}] lat[${bbox.south.toFixed(4)}, ${bbox.north.toFixed(4)}]`
  );

  const { items: rawRegionItems, failLog } = await fetchRegionItemsAdaptive(bbox, { label });
  // individual_exclusions（individual_overridesの逆、QID単位の精密除外）を適用する。
  // SPARQL側ではなくJS側でのポストフィルタにする理由：対象がごく少数（1件単位）で、
  // クエリ構造を変えずに安全・低リスクに実装できるため（島の一律クラス除外は
  // 見附島・雨晴の女岩等の正当なスポットを巻き込むため採用しない方針）。
  const regionItems = rawRegionItems.filter((item) => !individualExclusionQidSet.has(item.id));
  const individualExclusionCount = rawRegionItems.length - regionItems.length;
  if (individualExclusionCount > 0) {
    console.log(`   → 個別除外リストにより${individualExclusionCount}件を除外`);
  }
  console.log(`   → 地域全体のユニークWikidata項目数: ${regionItems.length}件`);
  // 【2026-10-07追加】座標を複数持つ項目（川の源流/河口等）の件数をログに出す。
  // 以前は代表点1つだけを残していたため、分割クエリの境界で項目ごと消える事故が
  // あった（CLAUDE.md参照）。今は全座標を保持して停留所ごとに一番近い座標を
  // 選ぶため実害はないが、件数の推移を監視できるようにしておく。
  const multiCoordCount = regionItems.filter((item) => (item.coordinates?.length || 0) >= 2).length;
  console.log(`   → 座標が2つ以上ある項目: ${multiCoordCount}件`);
  if (failLog.length > 0) {
    console.warn(`   ⚠️  取得を諦めた範囲: ${failLog.length}件（要確認）`);
  }
  // 【81】代わりのデータが無いまま諦めた範囲があれば止める。その範囲のスポットが丸ごと抜け、
  // 前回との差分では「原因不明の削除」に見えるだけだった（岐阜：名古屋の中心部の範囲がHTTP 500で抜け、
  // 名古屋市科学館・久屋大通公園など約200件が消えた）。上位の結果で埋めた範囲は中身がそろうため止めない。
  const abandoned = failLog.filter((f) => !f.recovered);
  if (abandoned.length > 0) {
    const detail = abandoned
      .map((f) => `lon[${f.bbox.west.toFixed(4)}, ${f.bbox.east.toFixed(4)}] lat[${f.bbox.south.toFixed(4)}, ${f.bbox.north.toFixed(4)}]（${f.reason}）`)
      .join('、');
    throw new Error(
      `${label}: スポットの取得で、代わりのデータが無いまま諦めた範囲が${abandoned.length}件あります: ${detail}。` +
        `その範囲のスポットが抜けるため止めます。WDQSが空いている時間に作り直してください。`
    );
  }

  await resolveUnresolvedPrefecturesViaFollowUp(regionItems);

  const excludedItems = await fetchExcludedItemsForLogging(bbox, { label: `${label} 除外統計`, maxDepth: STATS_MAX_SPLIT_DEPTH });
  logExclusionStats(regionItems, excludedItems, label);
  const suspiciousCheckGaps = [];
  // 【81】誤除外の疑い（記事・画像・sitelinks>=3なのに除外）の一覧を返し、spot-diff-report.jsonに残す。
  // 以前はログにP31の上位だけを出していて、どの項目かを見るには問い合わせ直すしかなかった
  const suspiciousItems = await checkSuspiciousExclusions(bbox, label, regionItems.length, { gaps: suspiciousCheckGaps });
  if (suspiciousCheckGaps.length > 0) {
    console.warn(
      `   ⚠️  [${label}] 誤除外チェックで取れなかった範囲: ${suspiciousCheckGaps.length}件。` +
        `公開の前に node scripts/recheck-suspicious-exclusions.js {コード} で取り直す（spot-diff-report.jsonのsuspiciousCheckGapsに記録）`
    );
  }

  const spotsByStation = buildStopSpotsFromRegionItems(stops, regionItems, radiusKm);

  const uniqueIds = new Set();
  for (const stopId of Object.keys(spotsByStation)) {
    for (const spot of spotsByStation[stopId]) uniqueIds.add(spot.id);
  }
  const idsToEnrich = Array.from(uniqueIds).filter((id) => !spotDetailsCache[id]);
  console.log(
    `   → 停留所に紐づくユニークスポット数: ${uniqueIds.size}件（うち新規enrichment対象: ${idsToEnrich.length}件）`
  );

  // regionItemsは地域全体でQIDごとに1件しかないため、そのままバッチenrichmentの入力にできる
  // （spotsByStationを走査して代表オブジェクトを探す必要がない）
  const idSet = new Set(idsToEnrich);
  const spotsToEnrich = regionItems
    .filter((item) => idSet.has(item.id))
    .map((item) => ({ ...item, description: '' }));

  await enrichSpotsBatchWithWikipedia(spotsToEnrich);

  for (const spot of spotsToEnrich) {
    spotDetailsCache[spot.id] = {
      description: spot.description,
      image: spot.image,
      wikipedia_url: spot.wikipedia_url,
    };
  }

  for (const stopId of Object.keys(spotsByStation)) {
    spotsByStation[stopId] = spotsByStation[stopId].map((spot) => {
      const detail = spotDetailsCache[spot.id];
      return detail ? { ...spot, ...detail } : spot;
    });
  }

  const normalizedOutput = buildIndexedSpotsOutput(spotsByStation);
  // excludedItemsはビルド間差分レポート（build-prefecture.js）が「消えたQIDの除外原因クラス」を
  // 表示するために使う。ログ専用に取得したものをそのまま返すだけで、追加のクエリは発生しない。
  const suspiciousExclusions = suspiciousItems.map((item) => ({
    qid: item.id,
    name: item.name,
    p31: item.instanceOfQids,
    matchedExcludedQids: item.matchedExcludedQids,
    confirmed: suspiciousConfirmedQidSet.has(item.id),
  }));
  return { normalizedOutput, spotsByStation, regionItems, excludedItems, failLog, suspiciousCheckGaps, suspiciousExclusions, spotDetailsCache };
}

/**
 * 停留所ごとのスポット一覧を、QID文字列の重複格納を避けた最終出力形式にまとめる。
 * {spots: {qid: 詳細}, stations: {stop_id: [{qid, distance}]}} という素朴な形式は
 * QID文字列とdistanceのフル精度浮動小数点が停留所×近傍スポットの組み合わせ分
 * （実測: 富山県で87,508件）繰り返し格納され、ファイルサイズを大きく圧迫する
 * （実測: 4,822.6KB → 1,551.4KB に圧縮、67.8%減）。
 * spotsIndex（QID配列）を県ごとに1つ持ち、spots/stationsはすべてその添字（整数）で参照する。
 * distanceは3桁（メートル精度）に丸める。
 *
 * 【2026-10-07追記】stationsの各エントリは、座標を複数持つ項目（川等）では
 * 停留所ごとに「一番近い座標」が異なりうる（buildStopSpotsFromRegionItems参照）。
 * 大多数（単一座標の項目）ではspots[]の代表点と一致するため、一致する場合は
 * 従来どおり[index, distance]の2要素のまま、一致しない場合だけ
 * [index, distance, latitude, longitude]の4要素にして個別の座標を持たせる
 * （全件に座標を複製するとファイルサイズが増えるため、必要な場合だけ追加する）。
 */
export function buildIndexedSpotsOutput(spotsByStation) {
  const spotsIndex = [];
  const qidToInt = new Map();
  const spotDetails = new Map();

  for (const stopId of Object.keys(spotsByStation)) {
    for (const spot of spotsByStation[stopId]) {
      if (!qidToInt.has(spot.id)) {
        qidToInt.set(spot.id, spotsIndex.length);
        spotsIndex.push(spot.id);
        spotDetails.set(spot.id, {
          name: spot.name,
          description: spot.description,
          image: spot.image,
          wikidata_url: spot.wikidata_url,
          wikipedia_url: spot.wikipedia_url,
          latitude: spot.latitude,
          longitude: spot.longitude,
          sitelinks: spot.sitelinks,
        });
      }
    }
  }

  const spots = spotsIndex.map((qid) => spotDetails.get(qid));
  const stations = {};
  for (const stopId of Object.keys(spotsByStation)) {
    stations[stopId] = spotsByStation[stopId].map((spot) => {
      const entry = [qidToInt.get(spot.id), Math.round(spot.distance * 1000) / 1000];
      const globalCoord = spotDetails.get(spot.id);
      if (spot.latitude !== globalCoord.latitude || spot.longitude !== globalCoord.longitude) {
        entry.push(Math.round(spot.latitude * 1e6) / 1e6, Math.round(spot.longitude * 1e6) / 1e6);
      }
      return entry;
    });
  }

  return { spotsIndex, spots, stations };
}
