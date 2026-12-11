/**
 * format.js - 画面に出す数の書き方をそろえる小さな関数
 *
 * 【2026-11-26、78本目、Minami決定】金額は「¥1,000」のように3桁ごとにカンマを入れる。
 * 以前はmain.jsだけにformatThousands()があり、一覧のカード・行き方・マイリスト・共有の文などは
 * 「¥2000」と出ていた（提出の画像に写るため直す）。main.js・route-formatter.js・favorites.jsから使う。
 * カンマを付けるのは表示のときだけ。マイリストの保存データ（roundTripFare）は数のまま保存・比較する。
 *
 * bundle-html.jsは全ファイルを1つのスクリプトにつなぐため、このファイルは使う側より先に並べる。
 */

/** 数字を3桁区切りにする（例: 1740 → "1,740"）。数でないもの（壊れた値）はそのまま文字にする */
export function formatThousands(n) {
  return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('ja-JP') : String(n);
}

/** 外から来た文字（写真の作者名など）をHTMLに入れるときの書き換え */
export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 【80本目、Minami決定】写真の作者とライセンスの1行の文字（「写真：作者名／CC BY-SA 4.0」）。
 * パブリックドメイン・CC0は「パブリックドメイン」。作者かライセンスが取れなかった写真は「写真：Wikimedia Commons」
 * （日本語版Wikipediaに直接上げられたファイルは「写真：Wikipedia 日本語版」）。image_creditが無ければ空文字。
 * image_creditはビルドのとき（scripts/build-pipeline/photo-credits.js）に付ける。
 */
export function photoCreditText(credit) {
  if (!credit || !credit.page_url) return '';
  if (credit.license) {
    const license = credit.public_domain ? 'パブリックドメイン' : credit.license;
    return credit.artist ? `写真：${credit.artist}／${license}` : `写真：${license}`;
  }
  return credit.source === 'ja' ? '写真：Wikipedia 日本語版' : '写真：Wikimedia Commons';
}

/**
 * 写真の下に出す1行（ファイルのページへのリンクはこの1つだけ）。1行に収まらなければCSSで…にする（.photo-credit）。
 * @param {object|undefined} credit spot.image_credit
 * @param {string} className 'detail-photo-credit' または 'photo-viewer-credit'
 */
export function photoCreditHtml(credit, className) {
  const text = photoCreditText(credit);
  if (!text) return '';
  return `<p class="photo-credit ${className}"><a href="${escapeHtml(credit.page_url)}" target="_blank" rel="noopener" title="${escapeHtml(text)}">${escapeHtml(text)}</a></p>`;
}
