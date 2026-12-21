// 期限が近いため取り込んでいないフィード（公開中の県の .build-complete.json の excluded_operators で、理由が
// 「運行期間がまもなく終わる」もの）について、gtfs-data.jp の今の版（rid="current"）の運行期間を並べる（【83】）。
// 今の版の終わりが --min-feed-end（20270112）より後になっていれば、その県を作り直すと取り込める。
// next_1 などの次の版は取り込まない（rid="current" だけを使う決まり）。
// 使い方: node scripts/expansion/expiry-next.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const pub=JSON.parse(fs.readFileSync(R+'config/published-prefectures.json','utf-8')).published;
const list=[];
for(const c of pub){const f=R+`data/derived/pref/${c}/.build-complete.json`;if(!fs.existsSync(f))continue;const j=JSON.parse(fs.readFileSync(f,'utf-8'));
 for(const e of j.excluded_operators||[])if(/まもなく終わる|運行期間/.test(e.reason))list.push({pref:c,op:e.operator,name:e.operator_name,reason:e.reason});}
const out=[];
for(const x of list){const[org,feed]=x.op.split('.');let cur=null,next=[];
 try{const r=await fetch(`https://api.gtfs-data.jp/v2/organizations/${org}/feeds/${feed}`,{headers:{'User-Agent':'michidokoro/1.0 (https://github.com/minami610/reverse-travel)'}});const j=await r.json();const b=j.body||j;
  for(const g of (b.gtfs_files||[])){if(g.rid==='current')cur=g;else next.push(`${g.rid}:${g.feed_start_date||g.from_date||''}-${g.feed_end_date||g.to_date||''}`);}
  if(!cur&&!b.gtfs_files)next.push('keys:'+Object.keys(b).join(','));}catch(e){next.push('ERR '+e.message);}
 out.push(`${x.pref}|${x.op}|${x.name}|was:${(x.reason.match(/feed_end_date=(\d+)/)||[])[1]}|current:${cur?(cur.feed_start_date||cur.from_date)+'-'+(cur.feed_end_date||cur.to_date):'none'}|${next.join(' ')}`);
 await new Promise(r=>setTimeout(r,300));}
console.log(out.join('\n'));
