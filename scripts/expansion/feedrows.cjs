// 提出物⑨の使用データの一覧（docs-dev/submission-open-data.md）に足す行を、公開した県の docs/data/pref/{コード}/data-sources.json から作る（【82】）。
// 出力：「| 番号 | 県 | 提供元 | データセット名 | 取得元 | ライセンス | 期間 |」の行、FORM で始まる応募フォーム用の行、EXC で始まる使っていないフィードの行。
// 使い方: node scripts/expansion/feedrows.cjs <リポジトリの根> <今の最後の番号> '[["44","大分"],["02","青森"]]'
const fs=require('fs');

const seen=new Set();
// feeds already in doc (by org/feed path)
const doc=fs.readFileSync(process.argv[2]+'/docs-dev/submission-open-data.md','utf8');
let n=Number(process.argv[3]);const rows=[];const form={};
for(const [code,name] of JSON.parse(process.argv[4])){
  const d=require(process.argv[2]+`/docs/data/pref/${code}/data-sources.json`);
  for(const f of d.feeds){
    const m=f.source_url.match(/organizations\/([^/]+)\/feeds\/([^/]+)/);
    const key=m?m[1]+'/'+m[2]:f.source_url;
    if(doc.includes(key)||seen.has(key))continue;seen.add(key);
    const ds=f.operator_name.replace(/^\S+\s+/,'');
    const fmt=s=>s?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}`:'';
    const lic=f.license_label.replace(/（.*/,'');
    rows.push(`| ${++n} | ${name} | ${f.feed_publisher_name} | ${ds} | gtfs-data.jp ${key} | ${lic} | ${fmt(f.feed_start_date)}〜${fmt(f.feed_end_date)} |`);
    (form[f.feed_publisher_name]??=[]).push(ds);
  }
  console.error(code,'feeds',d.feeds.length,'excluded',(d.excluded_feeds||[]).length);
  for(const e of d.excluded_feeds||[]) console.log(`EXC ${code} | ${e.operator_name} | ${e.reason} |`);
}
console.log(rows.join('\n'));
for(const [p,l] of Object.entries(form)) console.log(`FORM   - ${p}${l.map(x=>`「${x}」`).join('')}のGTFSデータ`);
