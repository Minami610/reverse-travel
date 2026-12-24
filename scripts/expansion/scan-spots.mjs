// 作った県の行き先から「場所ではないもの・住民のための施設・今は無いもの」の候補を洗い出す（【84】）。
// 【83】で 35都道府県を見直したときの洗い出し（名前・紹介文・P31 から拾う）と、今は無いものの決まり
// （【83】追記・【84】の1・2）をまとめたもの。拾うのは候補だけで、除くかどうかは人が1件ずつ決める。
//
// 拾う種類（名前・紹介文の最初の文・P31 のどれかに当たれば候補）：
//   団体・法人、出来事・催し、役所・裁判所、会社・本社、JCT・IC・料金所、公共ホール・文化センター・福祉施設、
//   住宅、運動施設、学校・病院・研究所、それに P31 が無いもの。
// 今は無いもの（P576・P3999・P582 のどれかがある、または紹介文の最初の文が「かつて〜あった」「〜に存在した」「〜にあった」）：
//   - もともと跡が場所のもの（城跡・古墳・遺跡など）は対象外。
//   - 残すのは「跡・碑がある」「文化財（P1435）」の2つだけ（【84】で sitelinks による「有名」はやめた）。
//     跡・碑は、名前が「跡」「跡地」で終わる・P31 が史跡や遺跡の側・Wikipedia の本文全体に
//     碑・跡が残・遺構・復元・移築・保存されて・史跡に指定・記念公園・跡地には などがある、のどれか。
//     本文の言葉は「跡地にマンションが建った」なども拾うため、当たった文を出して人が確かめる。
//   - 廃止日の読み違い（P576 などがあるのに紹介文が「〜にある」の形、まだ来ていない日付）は「要確認」として出す。
//   - config/spot-config.json の個別許可（individual_overrides）に入っているものは出さない（人が見て残すと決めたもの）。
//
// 使い方: node scripts/expansion/scan-spots.mjs <コード,コード,...> [--new-since=<git の版>] [--out=<出力.tsv>] [--all]
//   --all を付けると、候補に当たらない場所も「—」として出す（全部を1件ずつ見直すとき。【86】）。
//   --new-since を付けると、その版の docs/data に無かった場所（作り直して増えた場所）だけを見る。
//   出力は1行1件のタブ区切り（種類・県・QID・名前・P31・sitelinks・今は無いものの判定・根拠・紹介文の最初の文）。
import fs from 'fs';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/');
const UA = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const args = process.argv.slice(2);
const codes = (args.find((a) => !a.startsWith('--')) || '').split(',').filter(Boolean);
const since = (args.find((a) => a.startsWith('--new-since=')) || '').split('=')[1];
const outFile = (args.find((a) => a.startsWith('--out=')) || '').split('=')[1];
const listAll = args.includes('--all'); // 【86】候補に当たらない場所も出す（全部を1件ずつ見直すとき）
if (codes.length === 0) { console.error('使い方: node scripts/expansion/scan-spots.mjs <コード,...> [--new-since=<版>] [--out=<出力.tsv>]'); process.exit(1); }

const cfg = JSON.parse(fs.readFileSync(R + 'config/spot-config.json', 'utf-8'));
const allowed = new Set((cfg.individual_overrides?.qids || []).map((x) => x.qid));
const excluded = new Set((cfg.individual_exclusions?.qids || []).map((x) => x.qid));

// 【83】で候補にした P31（団体・法人、出来事、役所、会社、交通の施設、公共ホール、福祉、住宅、運動施設、学校など）
const REVIEW_CLASSES = new Set(('Q43229,Q5341295,Q22130673,Q783794,Q334453,Q4830453,Q11448283,Q155076,Q48204,Q40482169,Q24887161,Q7278,Q811930,Q740752,Q178790,Q163740,Q15911314,Q3982337,Q11446438,Q641066,Q13393265,Q2085381,Q4307514,Q11590703,Q4671277,Q3152824,Q2638480,Q781132,Q4508,Q275488,Q1880737,Q21073937,Q1656682,Q172754,Q40244,Q129596243,Q1079023,Q28966115,Q124414048,Q17051001,Q7625093,Q11424,Q15416,Q920600,Q11423116,Q27704723,Q21076217,Q44342,Q36192,Q11572071,Q1069,Q23498,Q8513,Q87167,Q107026784,Q11515059,Q9252000,Q756,Q101815,Q100705206,Q7138926,Q87760979,Q294422,Q108822337,Q2750585,Q190107,Q1021645,Q182060,Q2304397,Q13402009,Q847950,Q11287319,Q671224,Q1306854,Q360418,Q18142,Q1788454,Q1364150,Q785979,Q786014,Q11325969,Q728937,Q5503,Q34442,Q357685,Q2678338,Q18984099,Q15262,Q3809453,Q28109487,Q124642584,Q1339195,Q644371,Q1348073,Q4303352,Q77115,Q1329623,Q1060829,Q1763828,Q11588275,Q7075,Q48085397,Q27031009,Q604177,Q11388817,Q112904294,Q101542346,Q13226383,Q3469910,Q18674739,Q134497005,Q16363669,Q11363644,Q132510,Q1188480,Q1244442,Q96086399,Q11643957,Q156849,Q446013,Q31855,Q57951700,Q7315155,Q11315,Q213441,Q11707,Q1045860,Q260676,Q7979077,Q2178435,Q11396180,Q166118,Q83405,Q190928,Q10832530,Q181623,Q746628,Q11313995,Q57036,Q11392653,Q48835818,Q5056668,Q11421109,Q11562938,Q11505291,Q2190251,Q131216328,Q11459155,Q1780358,Q6586445,Q1188223,Q245016,Q11632281,Q464780,Q1070290,Q2151479,Q131263,Q82794,Q5327369,Q123705,Q2221906,Q24529780,Q11086229,Q11480694,Q11570788,Q207520,Q424857,Q486972,Q25964111,Q29430681,Q29428403,Q29441699,Q29428373,Q29431432,Q29428439,Q29441572,Q2643280,Q67197389,Q135236649,Q135236660,Q16887380,Q354341,Q11415433,Q1588579,Q1025961,Q20203727,Q2434238,Q2065736,Q1139795,Q15893266,Q96088545,Q96084375,Q19860854,Q27096213,Q271669,Q41176,Q24354,Q811979,Q1497364,Q56352703,Q1068623,Q11166728,Q1798641,Q21550989').split(','));
// 名前で拾う言葉（【83】と同じ）
const REVIEW_NAME = /会館|センター|ホール|市役所|区役所|役場|庁舎|裁判所|本社|本店|支店|ビル|ジャンクション|インターチェンジ|JCT|ＪＣＴ|IC$|ＩＣ|法人|協会|連盟|組合|党$|大会|博覧会|マラソン|フェスティバル|まつり$|祭り$|プライド|テント村|学園$|大学$|高校$|学校$|病院|図書館|公民館|福祉|市民|県民|町民|区民|村民|体育館|アリーナ|スタジアム|競技場|球場|プール|工場|発電所$|清掃|処理場|浄水場|団地|マンション|タワー$|放送|テレビ|ラジオ|新聞|銀行|郵便局|警察|消防|自衛隊|駐屯地|基地|空港|ターミナル|サービスエリア|パーキングエリア|ハイウェイ|料金所|研究所|研究センター|大学校|専門学校|学院|幼稚園|保育|会議所|商工会|老人|介護|斎場|霊園|火葬|営業所|支所|支社|協議会|委員会|航路|火災|事件|事故|鋼索線|新交通|[^峠]線$/;
// 紹介文の最初の文で拾う言葉（場所ではないもの）
const REVIEW_FIRST = /法人|団体|政党|組合|協会|企業|会社|事業所|本社|行事|大会|祭り|イベント|催し|博覧会|開催され|住宅|マンション|ジャンクション|インターチェンジ|料金所|公共ホール|文化センター|多目的ホール|福祉|児童館|老人|研究所|艦|潜水|駆逐|巡洋|輸送船|火災|事件|事故|一族|家系|氏族|藩主家|路線|航路|協議会|委員会|営業所|総称|諸島|列島/;
// 【86】P31 の名前で拾う言葉（艦船・家系・出来事・路線・団体・広すぎる地域。【85】の9都府県で見落とした種類）
const REVIEW_P31_LABEL = /艦|船|一族|家系|氏族|家族|火災|事件|事故|災害|出来事|路線|航路|鉄道|地下鉄|軌道|協議会|委員会|組織|団体|法人|企業|会社|営業所|支店|支社|事業所|行事|祭|映画祭|フェスティバル|大会|諸島|列島|群島|地方|地域|送信所|放送所|浄水場|研究所|ショッピング|商業|百貨店|運動公園|競技場|サービスエリア|パーキングエリア|軍事基地|基地|駐屯地/;

// 今は無いもの
const DEFUNCT_FIRST = /かつて.*(あった|存在した|所在した)|に存在した|にあった/;
const SITE_CLASS = /城|古墳|墳|遺跡|跡|貝塚|廃寺|国府|国衙|国分|城柵|宿場|関所|陣屋|代官所|台場|一里塚|史跡|窯|戦場|都城|駅家|守護所|御所|宮殿|首都|曲輪|経塚|官衙|藩校|郡役所|遺構|防塁|狼煙|砦/;
const REMAINS_TEXT = /碑|跡が残|遺構|復元|移築|保存されて|史跡に指定|記念公園|跡地には|名残/g;

const firstSentence = (d) => { const s = (d || '').replace(/\s+/g, ''); const i = s.indexOf('。'); return i < 0 ? s : s.slice(0, i + 1); };
const today = new Date().toISOString().slice(0, 10);

async function getJson(url) {
  for (let i = 0; i < 6; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (r.ok) return await r.json(); } catch { /* 取り直す */ }
    await new Promise((res) => setTimeout(res, 3000 * (i + 1)));
  }
  throw new Error(`取得できません: ${url}`);
}
const wd = (p) => getJson('https://www.wikidata.org/w/api.php?format=json&' + new URLSearchParams(p));

// 1. 県の場所を集める
const spots = new Map();
for (const code of codes) {
  const data = JSON.parse(fs.readFileSync(R + `data/derived/pref/${code}/spots-by-station.json`, 'utf-8'));
  let before = null;
  if (since) {
    try { before = new Set(JSON.parse(execSync(`git show ${since}:docs/data/pref/${code}/spots-by-station.json`, { cwd: R, maxBuffer: 1e9 }).toString()).spotsIndex); } catch { before = new Set(); }
  }
  data.spotsIndex.forEach((qid, i) => {
    if (before && before.has(qid)) return;
    const s = data.spots[i];
    if (!spots.has(qid)) spots.set(qid, { qid, name: s.name, desc: s.description || '', url: s.wikipedia_url, prefs: [] });
    spots.get(qid).prefs.push(code);
  });
}
const qids = [...spots.keys()];
console.error(`見る場所 ${qids.length}件（${codes.join('・')}${since ? `、${since} から増えたもの` : ''}）`);
if (qids.length === 0) process.exit(0);

// 2. Wikidata（P31・廃止日・文化財・sitelinks）
const claims = {};
for (let i = 0; i < qids.length; i += 50) {
  const j = await wd({ action: 'wbgetentities', ids: qids.slice(i, i + 50).join('|'), props: 'claims|sitelinks' });
  for (const [q, e] of Object.entries(j.entities || {})) {
    const c = e.claims || {};
    const v = (p) => (c[p] || []).map((x) => x.mainsnak?.datavalue?.value).filter(Boolean);
    claims[q] = { P31: v('P31').map((x) => x.id), P576: v('P576').map((x) => x.time), P3999: v('P3999').map((x) => x.time), P582: v('P582').map((x) => x.time), P1435: v('P1435').map((x) => x.id), sl: Object.keys(e.sitelinks || {}).length };
  }
}
const classIds = [...new Set(Object.values(claims).flatMap((c) => c.P31))];
const labels = {};
for (let i = 0; i < classIds.length; i += 50) {
  const j = await wd({ action: 'wbgetentities', ids: classIds.slice(i, i + 50).join('|'), props: 'labels', languages: 'ja|en' });
  for (const [q, e] of Object.entries(j.entities || {})) labels[q] = e.labels?.ja?.value || e.labels?.en?.value || q;
}

// 3. 洗い出し
const rows = [];
for (const s of spots.values()) {
  if (allowed.has(s.qid) || excluded.has(s.qid)) continue;
  const k = claims[s.qid] || { P31: [], P576: [], P3999: [], P582: [], P1435: [], sl: 0 };
  const p31 = k.P31.map((q) => labels[q] || q);
  const first = firstSentence(s.desc);
  const kinds = [];
  if (k.P31.length === 0) kinds.push('P31なし');
  if (k.P31.some((q) => REVIEW_CLASSES.has(q))) kinds.push('P31');
  if (REVIEW_NAME.test(s.name)) kinds.push('名前');
  if (REVIEW_FIRST.test(first)) kinds.push('紹介文');
  if (p31.some((l) => REVIEW_P31_LABEL.test(l))) kinds.push('P31名');

  // 今は無いもの
  const dates = [...k.P576, ...k.P3999, ...k.P582].map((t) => String(t).replace(/^\+/, '').slice(0, 10));
  const byP = dates.length > 0; const byT = DEFUNCT_FIRST.test(first);
  let defunct = ''; let basis = '';
  if (byP || byT) {
    const site = p31.some((l) => SITE_CLASS.test(l)) || /日本の城|城郭|城館|古墳|遺跡/.test(first);
    if (site) defunct = '対象外（もともと跡が場所）';
    else if (k.P1435.length) defunct = '残す：文化財（P1435）';
    else {
      let text = '';
      if (s.url) {
        const title = decodeURIComponent(s.url.split('/wiki/')[1] || '');
        const j = await getJson('https://ja.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', prop: 'extracts', explaintext: 1, redirects: 1, titles: title }));
        text = (Object.values(j.query?.pages || {})[0]?.extract || '').replace(/\s+/g, ' ');
      }
      const hits = []; let m; REMAINS_TEXT.lastIndex = 0;
      while ((m = REMAINS_TEXT.exec(text)) && hits.length < 3) hits.push('…' + text.slice(Math.max(0, m.index - 30), m.index + 25) + '…');
      const future = dates.some((d) => d > today);
      if (/跡(地)?$/.test(s.name) || p31.some((l) => /史跡|遺跡|跡/.test(l))) defunct = '残す：跡・碑（名前・P31）';
      else if (hits.length) { defunct = '要確認：本文に跡・碑の言葉'; basis = hits.join(' '); }
      else if (future) defunct = '要確認：廃止日がまだ来ていない';
      else if (byP && !byT && /にある|である。?$/.test(first)) defunct = '要確認：廃止日の読み違いかも（紹介文は「ある」）';
      else defunct = '除く';
    }
    if (!basis) basis = (byP ? `P576/P3999/P582=${dates.join(',')}` : '') + (byT ? (byP ? '・' : '') + '紹介文' : '');
    kinds.push('今は無い');
  }
  if (kinds.length === 0) { if (!listAll) continue; kinds.push('—'); }
  rows.push([kinds.join('・'), s.prefs.join('・'), s.qid, s.name, p31.join('・') || '(P31なし)', k.sl, defunct, basis, first.slice(0, 100)].join('\t'));
}
rows.sort();
const header = ['種類', '県', 'QID', '名前', 'P31', 'sitelinks', '今は無いものの判定', '根拠', '紹介文の最初の文'].join('\t');
const out = [header, ...rows].join('\n') + '\n';
if (outFile) fs.writeFileSync(outFile, out); else process.stdout.write(out);
console.error(`候補 ${rows.length}件`);
