// 全都道府県のgtfs-data.jpフィード棚卸し（【81】）。結果は scratchpad/inventory.json
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'); // リポジトリの根（このファイルは scripts/expansion/）
const require = createRequire(R + 'package.json');
const AdmZip = require('adm-zip');

const OUT = process.argv[2];
const CACHE = process.argv[3];
fs.mkdirSync(CACHE, { recursive: true });
const UA = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const API = 'https://api.gtfs-data.jp/v2';
const allow = JSON.parse(fs.readFileSync(R + 'config/license-allowlist.json', 'utf-8')).allowed_license_substrings;

async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
    } catch (e) { /* retry */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error('failed ' + url);
}
async function getZip(url, file) {
  if (fs.existsSync(file)) return fs.readFileSync(file);
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(file, b); return b; }
    } catch (e) { /* retry */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}
function lines(zip, name) {
  const e = zip.getEntries().find((x) => x.entryName.split('/').pop() === name);
  if (!e) return null;
  return e.getData().toString('utf-8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
}

const result = {};
const prefs = process.argv[4] ? process.argv[4].split(',').map(Number) : Array.from({ length: 47 }, (_, i) => i + 1);
for (const pref of prefs) {
  const list = await getJson(`${API}/feeds?pref=${pref}`);
  const feeds = [];
  for (const f of (list?.body || [])) {
    const rec = {
      org: f.organization_id, feed: f.feed_id, name: `${f.organization_name} ${f.feed_name}`,
      license: f.feed_license, discontinued: f.feed_is_discontinued,
      allowed: allow.some((s) => (f.feed_license || '').includes(s)),
      end: f.latest_feed_end_date, start: f.latest_feed_start_date,
    };
    if (!rec.discontinued) {
      const d = await getJson(`${API}/organizations/${f.organization_id}/feeds/${f.feed_id}`);
      const cur = (d?.body?.gtfs_files || []).find((x) => x.rid === 'current');
      rec.hasCurrent = !!cur;
      if (cur) {
        rec.cur_from = cur.from_date; rec.cur_to = cur.to_date;
        rec.next = (d.body.gtfs_files || []).filter((x) => x.rid !== 'current' && x.from_date > cur.from_date).map((x) => `${x.rid}:${x.from_date}~${x.to_date}`);
        const buf = await getZip(cur.gtfs_url, path.join(CACHE, `${f.organization_id}__${f.feed_id}__${cur.gtfs_file_uid}.zip`));
        if (buf) {
          try {
            const zip = new AdmZip(buf);
            const stops = lines(zip, 'stops.txt');
            rec.stops = stops ? stops.length - 1 : 0;
            const fi = lines(zip, 'feed_info.txt');
            if (fi && fi.length > 1) rec.feed_info = fi.slice(1).join(' | ');
            const fa = lines(zip, 'fare_attributes.txt');
            const fr = lines(zip, 'fare_rules.txt');
            rec.fare_attributes = fa ? fa.length - 1 : 0;
            rec.fare_rules = fr ? fr.length - 1 : 0;
            const routes = lines(zip, 'routes.txt');
            const hdr = routes ? routes[0].split(',') : [];
            const ti = hdr.indexOf('route_type');
            rec.route_types = routes ? [...new Set(routes.slice(1).map((l) => l.split(',')[ti]))].join('/') : '';
            rec.agency = (lines(zip, 'agency.txt') || []).slice(1).join(' | ').slice(0, 300);
          } catch (e) { rec.zip_error = String(e.message); }
        } else rec.zip_error = 'download failed';
      }
    }
    feeds.push(rec);
  }
  result[pref] = feeds;
  console.log(pref, feeds.length, feeds.filter((x) => x.allowed && !x.discontinued).length);
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
}
console.log('DONE');
