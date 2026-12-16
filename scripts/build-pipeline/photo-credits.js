/**
 * photo-credits.js - 場所の写真の作者とライセンスを取る（【80】、Minami決定）
 *
 * 写真（spot.image）は、Wikipediaの記事の代表画像のサムネイル（thumb.wikimedia.org/wikipedia/commons/thumb/…）か、
 * WikidataのP18（commons.wikimedia.org/wiki/Special:FilePath/…）で、ほとんどがWikimedia Commonsのファイル。
 * CC BY・CC BY-SAの写真は作者名とライセンスを示す必要があるため、ビルドのときにファイルの置き場所のAPI
 * （imageinfoのextmetadata：Artist・LicenseShortName・LicenseUrl）から写真ごとに取り、
 * spot.image_credit = { artist, license, license_url, public_domain, page_url, source } として持たせる。
 * 日本語版Wikipediaに直接上げられたファイル（/wikipedia/ja/）は ja.wikipedia.org のAPIで同じように取る。
 * 作者かライセンスが取れなかった写真も page_url（ファイルのページ）だけは持たせ、画面では「写真：Wikimedia Commons」として
 * そのページへリンクする。
 *
 * 件数0の成功は失敗：写真が1枚以上あるのに作者とライセンスが1件も取れなければ例外にする（呼び出し側でビルドを止める）。
 */

// Wikipediaの紹介文の取得と同じUser-Agent（Wikimediaの決まりで、アプリ名と連絡先を入れる）
const USER_AGENT = 'michidokoro/1.0 (https://github.com/minami610/reverse-travel)';
const API_BY_SOURCE = {
  commons: 'https://commons.wikimedia.org/w/api.php',
  ja: 'https://ja.wikipedia.org/w/api.php',
};
const BATCH_SIZE = 50; // titlesの上限（ボットでない利用者は50件）
const ARTIST_MAX_CHARS = 80; // 画面では1行に収まるよう…で省く。データとしても長すぎるものは切る

/**
 * 写真のURLから、ファイルの置き場所（commons／ja）とファイル名を取り出す。分からなければnull。
 * 例：https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0c/Takamatsu_castle09s3872.jpg/330px-Takamatsu_castle09s3872.jpg?…
 *     http://commons.wikimedia.org/wiki/Special:FilePath/Tawa-jinja%20%28Sanuki%29%2C%20haiden.jpg
 */
export function parseImageFile(url) {
  if (!url || typeof url !== 'string') return null;
  const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const special = url.match(/^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)/);
  if (special) return { source: 'commons', file: safeDecode(special[1]).replace(/_/g, ' ') };
  const thumb = url.match(/^https?:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/(commons|ja)\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)\//);
  if (thumb) return { source: thumb[1], file: safeDecode(thumb[2]).replace(/_/g, ' ') };
  // 元の大きさのファイル。Wikipediaの記事の代表画像では「?utm_source=ja.wikipedia.org&…」が付くことがある
  // （【81】：付いているものを$で弾いていて、岡山・徳島・長野・岐阜の15枚に作者が付いていなかった）。
  const original = url.match(/^https?:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/(commons|ja)\/[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)(?:[?#].*)?$/);
  if (original) return { source: original[1], file: safeDecode(original[2]).replace(/_/g, ' ') };
  return null;
}

/** ファイルのページのURL（imageinfoが返さなかったときの代わり） */
export function filePageUrl(source, file) {
  const host = source === 'ja' ? 'ja.wikipedia.org' : 'commons.wikimedia.org';
  return `https://${host}/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`;
}

/** extmetadataのArtist（HTMLを含む）を文字だけにする */
export function artistToText(html) {
  if (!html) return '';
  const text = String(html)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > ARTIST_MAX_CHARS ? `${text.slice(0, ARTIST_MAX_CHARS - 1)}…` : text;
}

/** パブリックドメイン・CC0か（画面では「パブリックドメイン」と出す） */
export function isPublicDomainLicense(shortName, licenseUrl) {
  return /^(public domain|pd\b|pd-|cc0)/i.test(shortName || '')
    || /creativecommons\.org\/(publicdomain|licenses\/mark)/i.test(licenseUrl || '');
}

async function fetchJson(url) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(60000) });
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status}`);
      console.warn(`   ⚠️ 写真の作者の取得: HTTP ${res.status}（${attempt}回目）→ 待って再試行`);
    } catch (e) {
      if (attempt === 4) throw e;
      console.warn(`   ⚠️ 写真の作者の取得: ${e.message}（${attempt}回目）→ 待って再試行`);
    }
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw new Error('写真の作者の取得に失敗しました');
}

/**
 * ファイル名の一覧について、imageinfoのextmetadataを取る。続き（continue）まで読む。
 * @returns {Map<string, {artist, license, license_url, public_domain, page_url}>} キーは渡したファイル名
 */
async function fetchCreditsFor(source, files) {
  const result = new Map();
  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE);
    const titleToFile = new Map(batch.map((f) => [`File:${f}`, f]));
    let cont = {};
    for (let guard = 0; guard < 100; guard += 1) {
      const params = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
        iiprop: 'extmetadata|url', iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
        iiextmetadatalanguage: 'ja', titles: [...titleToFile.keys()].join('|'), ...cont,
      });
      const data = await fetchJson(`${API_BY_SOURCE[source]}?${params}`);
      // 渡した名前と、APIがそろえた名前（normalized）を結ぶ
      const normalizedToFile = new Map(titleToFile);
      for (const n of data.query?.normalized || []) {
        if (titleToFile.has(n.from)) normalizedToFile.set(n.to, titleToFile.get(n.from));
      }
      for (const page of data.query?.pages || []) {
        const file = normalizedToFile.get(page.title);
        const info = page.imageinfo?.[0];
        if (!file || !info) continue;
        const meta = info.extmetadata || {};
        const license = (meta.LicenseShortName?.value || '').replace(/<[^>]*>/g, '').trim();
        const licenseUrl = (meta.LicenseUrl?.value || '').trim();
        const prev = result.get(file) || {};
        result.set(file, {
          ...prev,
          artist: prev.artist || artistToText(meta.Artist?.value),
          license: prev.license || license,
          license_url: prev.license_url || licenseUrl,
          public_domain: prev.public_domain || isPublicDomainLicense(license, licenseUrl),
          page_url: prev.page_url || info.descriptionurl || filePageUrl(source, file),
        });
      }
      if (!data.continue) break;
      const { continue: _c, ...rest } = data.continue;
      cont = { ...rest, continue: data.continue.continue };
    }
  }
  return result;
}

/**
 * spots（buildIndexedSpotsOutputのspots配列）の写真ごとに image_credit を付ける（配列の中身を書き換える）。
 * @returns {{withImage:number, credited:number, linkOnly:number, unparsed:number}}
 */
export async function addPhotoCredits(spots, label = '') {
  const filesBySource = { commons: new Set(), ja: new Set() };
  const parsedBySpot = new Map();
  let withImage = 0;
  let unparsed = 0;
  for (const spot of spots) {
    if (!spot || !spot.image) continue;
    withImage += 1;
    const parsed = parseImageFile(spot.image);
    if (!parsed) { unparsed += 1; continue; }
    parsedBySpot.set(spot, parsed);
    filesBySource[parsed.source].add(parsed.file);
  }
  const creditsBySource = {};
  for (const source of Object.keys(filesBySource)) {
    const files = [...filesBySource[source]].sort();
    creditsBySource[source] = files.length ? await fetchCreditsFor(source, files) : new Map();
  }
  let credited = 0;
  let linkOnly = 0;
  for (const [spot, { source, file }] of parsedBySpot) {
    const c = creditsBySource[source].get(file);
    const pageUrl = c?.page_url || filePageUrl(source, file);
    const hasArtist = Boolean(c?.artist);
    const hasLicense = Boolean(c?.license);
    // 作者とライセンスの両方が取れたもの（パブリックドメインは作者が無くてもよい）を「取れた」と数える
    if (c && hasLicense && (hasArtist || c.public_domain)) {
      spot.image_credit = {
        artist: c.artist || '',
        license: c.license,
        license_url: c.license_url || '',
        public_domain: Boolean(c.public_domain),
        page_url: pageUrl,
        source,
      };
      credited += 1;
    } else {
      spot.image_credit = { page_url: pageUrl, source };
      linkOnly += 1;
    }
  }
  console.log(`  - 写真の作者とライセンス${label ? `（${label}）` : ''}: 写真${withImage}枚のうち、取れた${credited}枚・ファイルのページへのリンクだけ${linkOnly}枚・URLからファイル名が分からない${unparsed}枚`);
  if (withImage > 0 && credited === 0) {
    throw new Error(`${label}: 写真が${withImage}枚あるのに、作者とライセンスが1件も取れませんでした（件数0の成功は失敗）`);
  }
  return { withImage, credited, linkOnly, unparsed };
}
