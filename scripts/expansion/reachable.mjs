// 県のどこかの駅から往復¥2,000以内で行けるスポットのQIDを書き出す（見直しの対象を絞るため）
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';import path from 'path';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const u=(p)=>pathToFileURL(path.join(R,p)).href;
global.window={EMBEDDED_SPOT_RANKING_CONFIG:JSON.parse(fs.readFileSync(R+'config/spot-ranking-config.json','utf-8'))};
const {FareCalculator}=await import(u('assets/js/fare-calculator.js'));const {SpotFinder}=await import(u('assets/js/spot-finder.js'));const {mergeIndexedSpotRegions}=await import(u('assets/js/gtfs-loader.js'));
const code=process.argv[2];const rj=(f)=>JSON.parse(fs.readFileSync(R+`data/derived/pref/${code}/${f}`,'utf-8'));
const data={fareData:rj('fare-lookup-tables.json'),stopsMetadata:rj('stops-metadata.json'),routeInfo:rj('route-info.json'),routeDetails:rj('route-details.json'),stations:rj('stations.json')};
const raw=rj('spots-by-station.json');const m=mergeIndexedSpotRegions([raw]);data.spots=m.spots;data.spotsByStation=m.spotsByStation;
const fc=new FareCalculator(data);const sf=new SpotFinder(data);const got=new Set();
for(const id of Object.keys(data.stations)){const cum=await fc.calculateReachable(id,2000);const sp=await sf.findSpots(cum);for(const s of sp)got.add(s.qid||s.id||s.wikidata_id)}
console.log('県のスポット',raw.spotsIndex.length,'どこかから¥2,000以内',got.size, [...got].slice(0,3));
fs.writeFileSync(`${process.argv[3]||'reach-'+code+'.json'}`,JSON.stringify([...got]));
