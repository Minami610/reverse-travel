/**
 * 【85】QLever（フライブルク大学の Wikidata の写し）への SPARQL の問い合わせ。
 *
 * 東京の中心部（日比谷・銀座のあたり）は WDQS（query.wikidata.org）で範囲を深さ8まで分けても
 * HTTP 500 が続き、行き先を作れなかった。1/4 の石川の作り直しで WDQS を使うため、WDQS へ重い問い合わせを
 * 送らずに済むよう、東京の行き先の取得は QLever で行う（build-prefecture.js の QLEVER_PREFS）。
 *
 * QLever の決まり（2026-12-24 に確かめた）：
 * - 1つの利用者につき「60秒あたり問い合わせの時間30秒まで」。こえると HTTP 429 と
 *   「Please retry in Ns」の文が返る。その秒数＋少し待ってやり直す（WDQS の 429 とは別物）。
 * - wikibase:box・wikibase:label の SERVICE は無い（範囲は geof:longitude/latitude の FILTER で絞る）。
 * - GROUP_CONCAT は IRI・座標の値をそのまま連ねられないため STR() で文字にする。
 * - 座標は "POINT(139.753304 35.676350)"（WDQS は "Point(139.753304 35.67635)"）。
 * - データは Wikidata の全量ダンプに、そのあとの編集を足し続けたもの（stats の name-index と、
 *   schema:dateModified の最大値で時点を見る。fetchQleverDataTimestamp()）。
 */

export const QLEVER_WIKIDATA_SPARQL = 'https://qlever.dev/api/wikidata';
const USER_AGENT = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const REQUEST_TIMEOUT_MS = 120000;
const MAX_ATTEMPTS = 8;
// 続けて送るときの間隔（枠に余裕を持たせる）
const MIN_INTERVAL_MS = 1500;
const MAX_BUDGET_WAIT_MS = 2 * 60 * 60 * 1000;

let lastRequestAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * QLever に問い合わせて bindings を返す。429（枠の使い切り）は書かれた秒数を待ってやり直す。
 * 時間切れ（QLever は 429 に "Operation timed out" を入れて返す）はやり直さず、ok:false で返す
 * （呼び出し側が範囲を分ける）。
 */
export async function qleverQuery(query) {
  let lastReason = 'unknown';
  let budgetWaitMs = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    const t0 = Date.now();
    let response;
    let text;
    try {
      response = await fetch(QLEVER_WIKIDATA_SPARQL, {
        method: 'POST',
        headers: {
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/sparql-results+json',
        },
        body: new URLSearchParams({ query }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      text = await response.text();
    } catch (error) {
      lastReason = error.message;
      console.warn(`    ⚠️  QLever ${error.name}（${attempt}/${MAX_ATTEMPTS}）: ${error.message}`);
      await sleep(5000 * attempt);
      continue;
    }
    const elapsedMs = Date.now() - t0;
    if (process.env.QLEVER_DEBUG) console.log(`    [QLever] ${response.status} ${elapsedMs}ms ${text.length}B`);
    if (response.ok) {
      const data = JSON.parse(text);
      return { ok: true, elapsedMs, bindings: data.results?.bindings || [] };
    }
    let exception = '';
    try {
      exception = JSON.parse(text).exception || '';
    } catch {
      exception = text.slice(0, 200);
    }
    const budget = exception.match(/retry in (\d+)s/i);
    if (response.status === 429 && budget) {
      // 枠（60秒に30秒・1時間に600秒）を使い切ったときは、書かれた秒数を待つ。やり直しの回数には数えない
      // （数えると、待てば取れる範囲を「失敗」として分け、問い合わせをかえって増やすため）。待つ合計は2時間まで。
      const seconds = parseInt(budget[1], 10) + 2;
      budgetWaitMs += seconds * 1000;
      if (budgetWaitMs > MAX_BUDGET_WAIT_MS) return { ok: false, reason: 'QLever の問い合わせの枠を待つ時間が2時間をこえた' };
      if (seconds > 30) console.log(`    ⏳ QLever の問い合わせの枠を使い切ったため ${seconds} 秒待つ`);
      await sleep(seconds * 1000);
      attempt -= 1;
      continue;
    }
    if (/Operation timed out/i.test(exception)) {
      return { ok: false, elapsedMs, reason: `QLever 時間切れ（${exception.slice(0, 80)}）` };
    }
    lastReason = `HTTP ${response.status}（${exception.slice(0, 120)}）`;
    if ([429, 500, 502, 503, 504].includes(response.status)) {
      console.warn(`    ⚠️  QLever ${lastReason}（${attempt}/${MAX_ATTEMPTS}）`);
      await sleep(10000 * attempt);
      continue;
    }
    return { ok: false, elapsedMs, reason: lastReason };
  }
  return { ok: false, reason: lastReason };
}

/**
 * QLever のデータの時点（ダンプの日付と、足された編集の一番新しい時刻）。ビルドのログと報告に残す。
 */
export async function fetchQleverDataTimestamp() {
  let indexName = null;
  try {
    const res = await fetch(`${QLEVER_WIKIDATA_SPARQL}?cmd=stats`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) });
    indexName = (await res.json())['name-index'] || null;
  } catch {
    indexName = null;
  }
  const r = await qleverQuery('PREFIX schema: <http://schema.org/> SELECT (MAX(?d) AS ?m) WHERE { ?x schema:dateModified ?d }');
  const latestEdit = r.ok ? r.bindings[0]?.m?.value || null : null;
  return { indexName, latestEdit };
}
