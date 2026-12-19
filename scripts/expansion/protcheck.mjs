// 守護クラス候補が、指定した県の範囲（停留所3km以内）で除外されている項目を何件生き返らせるか
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const m=await import(pathToFileURL(R+'scripts/build-pipeline/generate-spots-by-region.js').href);
const UA='michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const cls=process.argv[2].split(',');const prefs=process.argv[3].split(',');
const cfg=JSON.parse(fs.readFileSync(R+'config/spot-config.json','utf-8'));
const d=(a,b,c,e)=>{const r=Math.PI/180,x=Math.sin((c-a)*r/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin((e-b)*r/2)**2;return 12742*Math.asin(Math.sqrt(x))};
async function sparql(q){for(let i=0;i<4;i++){try{const r=await fetch('https://query.wikidata.org/sparql',{method:'POST',headers:{'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded',Accept:'application/sparql-results+json'},body:'query='+encodeURIComponent(q)});if(r.ok)return (await r.json()).results.bindings}catch{}await new Promise(r=>setTimeout(r,8000))}throw new Error('sparql')}
for(const code of prefs){
  const stops=JSON.parse(fs.readFileSync(R+`data/derived/pref/${code}/stops-metadata.json`,'utf-8'));
  const {kept}=m.filterGeographicOutliers(stops);const b=m.computeBoundingBox(kept,cfg.search_radius_km);
  const rows=await sparql(`SELECT DISTINCT ?item ?itemLabel ?coord WHERE { SERVICE wikibase:box { ?item wdt:P625 ?coord . bd:serviceParam wikibase:cornerWest "Point(${b.west} ${b.south})"^^geo:wktLiteral ; wikibase:cornerEast "Point(${b.east} ${b.north})"^^geo:wktLiteral . } VALUES ?c { ${cls.map(c=>'wd:'+c).join(' ')} } ?item wdt:P31/wdt:P279* ?c . ?a schema:about ?item ; schema:isPartOf <https://ja.wikipedia.org/> . SERVICE wikibase:label { bd:serviceParam wikibase:language "ja,en". } }`);
  const spots=JSON.parse(fs.readFileSync(R+`data/derived/pref/${code}/spots-by-station.json`,'utf-8'));const have=new Set(spots.spotsIndex);
  const seen=new Map();
  for(const r of rows){const q=r.item.value.split('/').pop();const [lon,lat]=r.coord.value.replace(/Point\(|\)/g,'').split(' ').map(Number);let best=1e9;for(const s of stops){const k=d(lat,lon,s.stop_lat,s.stop_lon);if(k<best)best=k}const o=seen.get(q);if(!o||best<o.near)seen.set(q,{name:r.itemLabel.value,near:best})}
  const near=[...seen].filter(([,v])=>v.near<=3);
  console.log(`[${code}] 範囲内 ${seen.size}件、停留所3km以内 ${near.length}件、うち今スポットに無い ${near.filter(([q])=>!have.has(q)).length}件`);
  for(const [q,v] of near)console.log(`   ${q} ${v.name} ${v.near.toFixed(1)}km ${have.has(q)?'（すでにスポット）':'（今は除外＝生き返る候補）'}`);
}
