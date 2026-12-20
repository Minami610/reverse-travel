// 回帰の基準値の候補を出す（verify-regression.jsと同じ計算）。使い方: node baseline.mjs <コード> [駅名,駅名...]（駅名なしなら到達の多い駅の上位）
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';import path from 'path';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const u=(p)=>pathToFileURL(path.join(R,p)).href;
global.window={EMBEDDED_SPOT_RANKING_CONFIG:JSON.parse(fs.readFileSync(R+'config/spot-ranking-config.json','utf-8'))};
const {FareCalculator}=await import(u('assets/js/fare-calculator.js'));const {SpotFinder}=await import(u('assets/js/spot-finder.js'));const {mergeIndexedSpotRegions}=await import(u('assets/js/gtfs-loader.js'));
const code=process.argv[2];const rj=(f)=>JSON.parse(fs.readFileSync(R+`data/derived/pref/${code}/${f}`,'utf-8'));
const data={fareData:rj('fare-lookup-tables.json'),stopsMetadata:rj('stops-metadata.json'),routeInfo:rj('route-info.json'),routeDetails:rj('route-details.json'),stations:rj('stations.json')};
const m=mergeIndexedSpotRegions([rj('spots-by-station.json')]);data.spots=m.spots;data.spotsByStation=m.spotsByStation;
const fc=new FareCalculator(data);const sf=new SpotFinder(data);
const names=process.argv[3]?process.argv[3].split(','):null;
if(!names){const res=[];for(const [id,s] of Object.entries(data.stations)){const r=await fc.calculateReachable(id,2000);res.push([s.display_name,r.length])}res.sort((a,b)=>b[1]-a[1]);console.log(res.slice(0,25).map(x=>x.join(':')).join('  '));process.exit(0)}
for(const n of names){const ids=Object.entries(data.stations).filter(([,s])=>s.display_name===n);if(ids.length!==1){console.log(n,'一致',ids.length);continue}const id=ids[0][0];const out={};
for(const b of [400,1000,2000]){const cum=await fc.calculateReachable(id,b);const all=await sf.findSpots(cum);const band=all.filter(s=>s.source_round_trip_fare>b-200);const tr=band.filter(s=>s.source_reach_by==='transfer').length;out[b]={reachable:cum.length,spots:band.length};if(b===2000)out[b].transfer=tr}
console.log(JSON.stringify({display_name:n,budgets:out}))}
