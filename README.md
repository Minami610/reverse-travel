# みちどころ ―近くの未知の場所を探そう―

出発駅と予算（往復の交通費）を入れると、その予算で**電車・バスだけ**で日帰りで行ける、地元の人もあまり知らない場所を地図と一覧で見せるウェブアプリです。

**公開URL**：https://minami610.github.io/reverse-travel/
（リポジトリ名は reverse-travel のままです。旧称：逆引き旅行アプリ）

![富山駅前から往復¥800で行ける場所（PC・2Dの地図と一覧）](docs-dev/images/readme-screenshot.png)

---

## 何ができるか

- **予算から行き先を探す**：出発駅と往復の予算（¥200〜¥2,000、¥100きざみ）を選ぶと、その金額で行ける場所を地図のピンと一覧で出します。一覧は「¥601〜¥800 の場所」のように、予算の少し下から予算までの金額帯で並びます。
- **－／＋で範囲を広げる・狭める**：結果の画面で金額を変えると、地図の円・ピン・一覧が一緒に変わります。新しく行けるようになった場所はオレンジの「NEW」ピンで出ます。
- **詳しい情報**：行き方（乗る路線・乗換・運賃・片道の時間）、1日の便数、写真、紹介文。便の少ない路線には「この路線を応援」の印が付きます。
- **2D・3Dの地図**：国土地理院のベクトルタイルと標高タイルで、平らな地図と立体の地形を切り替えられます。
- **マイリスト・共有**：気になった場所を☆で保存したり、共有したりできます。

予算に入るのは**交通費（往復）だけ**です。日帰りを前提にしています。上限を¥2,000にしているのは、遠くへ行けることではなく「休日に小銭で行ける近所の、知らなかった場所」を見つけてもらうためです。

## 出発地として対応している地域

いま出発地に選べるのは、次の18県の駅・停留所です。行き先は、公共交通で行ければ県外でもかまいません。

- **福島県**（いわき市・双葉郡〈新常磐交通〉と本宮市・大玉村のバス。JRと、福島交通・会津バスなどの路線バスは入っていません）
- **栃木県**（足利市・那須塩原市・那須町・大田原市・矢板市・壬生町のバス。JR・東武と、日光市営バス・関東自動車などの路線バスは入っていません）
- **群馬県**（前橋市〈永井バス〉・太田市・安中市・大泉町のバス。JR・私鉄と、ほかの路線バスは入っていません）
- **新潟県**（糸魚川市・上越市・加茂市・村上市のバス）
- **富山県**
- **石川県**（白山市・小松市・野々市市・内灘町のコミュニティバスと、金沢駅西口など金沢市の一部の停留所）
- **山梨県**（甲斐市・市川三郷町・南部町・小菅村のバス。JR・富士急行と路線バスは入っていません）
- **長野県**（JRと、東信地域の千曲バス・上田バス・東信観光バスの路線は入っていません）
- **岐阜県**（JRと、岐阜市を中心に走る岐阜バスの路線は入っていません）
- **愛知県**（知多バス・あおい交通と県内の市町のバス・渡船。JR・名鉄・近鉄の電車、名古屋市営の地下鉄・バス、名鉄バスは入っていません）
- **三重県**（三重交通の路線バス・伊勢鉄道と県内の市町のバス・定期船。JR・近鉄は入っていません）
- **滋賀県**（県内の市町のコミュニティバス。JR・近江鉄道の電車・京阪と、市町のバスでない路線バスは入っていません）
- **兵庫県**（県内の市町のコミュニティバスと淡路島の航路。JR・私鉄と、神姫バス・全但バス・神戸市バスなどの路線バスは入っていません）
- **和歌山県**（熊野御坊南海バス・明光バス・龍神自動車・南海りんかんバス・中紀バスと市町のバス。JR・南海電鉄・和歌山バスは入っていません）
- **島根県**（益田市の乗合タクシーと、松江市の周辺部のコミュニティバス。JR・一畑電車・一畑バス・松江市営バスは入っていません）
- **岡山県**（井原市〈北振バス・あいあいバス〉・新見市・瀬戸内市・早島町・奈義町のバス）
- **徳島県**（徳島バス・徳島市営バスと県内の市町のバス。JRと徳島バス南部の路線は入っていません）
- **香川県**（高松市とその周辺の、ことでんの電車・バスの沿線）

全国（データのある約43都道府県）へ広げる作業を進めています。

## 使い方

1. 出発駅の名前を入れて候補から選びます（同じ名前の駅がほかの県にもあるときは、候補に県名が出ます）。
2. スライダーで往復の予算を選び、「この条件で探す」を押します。
3. 地図のピン（紺＝みちどころ、オレンジ＝NEW）か一覧のカードを押すと、詳しい情報が出ます。
4. －／＋で金額を変えたり、「出発地を変える」で出発駅を変えたりできます。

アプリの中の「使い方」に、画面ごとの説明があります。

---

## データの出典とライセンス

アプリの「データ出典・免責」の画面に、実際に使っているフィードの一覧（公開元・版・期間・ライセンス）を出しています。この一覧はビルドのときに取り込んだデータから作るため、画面と中身が食い違いません。

- **運賃・経路・停留所（GTFS／GTFS-JP）**：主に [GTFSデータリポジトリ（gtfs-data.jp）](https://gtfs-data.jp/) の API v2 から取得しています（香川県のことでんの電車・バスは、事業者のサイトから直接取得）。ライセンスはフィードごとに CC0 1.0・CC BY 4.0・CC BY 2.1 JP で、CC BY のものは各公開元を出典画面に出しています。フィードの一覧は [docs-dev/submission-open-data.md](docs-dev/submission-open-data.md) にもあります。
- **観光地の名前・分類・座標**：[Wikidata](https://www.wikidata.org/)（[CC0](https://creativecommons.org/publicdomain/zero/1.0/deed.ja)）
- **観光地の紹介文**：[Wikipedia 日本語版](https://ja.wikipedia.org/) の記事（本文は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ja)）
- **写真**：[Wikimedia Commons](https://commons.wikimedia.org/) の各ファイル（ライセンスはファイルごとに異なります）。写真の作者とライセンスは、アプリの各場所の詳細と拡大表示に「写真：作者名／ライセンス」として出し、ファイルのページへリンクしています。
- **地図**：[国土地理院ベクトルタイル提供実験](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment)を加工して作成（[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)）。3Dの地形には[地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)の標高タイル、地図を読み込む前とWebGLが使えない端末には淡色地図を使っています。
- **市区町村の境界（ビルドのときだけ）**：国土交通省 国土数値情報「行政区域データ」（N03）。同じ名前の駅・停留所を市区町村名で区別するために使います。

表示する運賃・所要時間・経路・観光情報はオープンデータから自動で作ったもので、**正確性・完全性・最新性は保証しません**。お出かけの前に、各交通事業者・施設の公式の案内を確かめてください。

## 仕組み

バックエンドの無い静的サイトです。重い計算はすべてビルドのときに済ませ、県ごとのJSONとして `docs/data/` に置いています。ブラウザはそれを読むだけで検索します。

```
gtfs-data.jp API v2 ─┐
事業者のサイト ───────┼→ GTFSの取得 → ライセンス・運賃データ・運行期間の確認 → 運賃表（均一運賃型／OD運賃表型を自動判定）
                      │                                                     → 駅のまとめ（駅IDごと）・経路・所要時間・1日の便数・待ち時間
Wikidata（SPARQL）───→ 県の範囲の場所を一括取得 → 除外（住民のための施設など）→ 停留所ごとの近くの場所
Wikipedia／Commons ──→ 紹介文・写真・写真の作者とライセンス
                                   ↓
                     data/derived/pref/{県コード}/（ビルド結果、Git管理外）
                                   ↓ generate-site-data.js（公開する県だけ）
                     docs/data/ ＋ docs/index.html（GitHub Pages）
                                   ↓
     ブラウザ：出発駅から予算内で行ける駅を運賃表で求め、その駅の近くの場所を金額帯で並べる
```

- 運賃は GTFS の `fare_rules.txt` を実データから読み、均一運賃型か OD運賃表型かを自動で判定します（設定ファイルの想定は信用しません）。乗換は2区間の運賃の合計で判定します。
- 経路は「一定の便数がある路線の中で所要時間が最短」を選び、待ち時間（運行時間帯÷便数÷2）も考えます。
- 場所は Wikidata の分類（P31）で、住民のための施設（学校・病院・役所など）を除き、景色になりうるもの（橋・川・ダム・寺社など）は残します。除外の決まりはすべて `config/spot-config.json` にあります。知名度の高すぎる場所（Wikidata のサイトリンク〈各言語版の記事などへのリンク〉が10以上）は検索のときに除きます。
- gtfs-data.jp のカタログから取得するため、ダイヤ改正で新しい版が出たら、同じ手順で作り直せます。

## ビルドと検証の手順

Node.js 18 以上が必要です。

```bash
npm install

# 1. 県ごとにデータを作る（例：富山県。37＝香川、16＝富山、17＝石川）
node scripts/build-prefecture.js 16 --force
#    作り直さずに写真の作者とライセンスだけを足すとき
node scripts/add-photo-credits.js 37 17

# 2. 公開する県（config/published-prefectures.json）だけを docs/data/ へ出す
node scripts/build-pipeline/generate-site-data.js

# 3. 1つのHTMLにまとめる（dist/index.html を作り、docs/index.html にコピー）
npm run bundle

# 4. 検証（この順番で）
npm run verify-render       # jsdomで初期表示・検索結果・出典画面が描けるか
npm run verify-layout       # 実際のブラウザ（GPU）で重なり・見切れ・地図の動き（2,000項目以上）
npm run verify-regression   # 代表駅の到達駅数・場所の数が基準値と一致するか
npm run verify-local        # 公開する県のデータがそろい、検索が通るか
```

- 手元で開くときは `npx http-server docs -p 8080 -c-1` で配信し、http://localhost:8080/ を開きます（`file://` では読み込めません）。
- `build-prefecture.js` は県ごとに完了の印を残し、作り直すときは `--force` を付けます。場所の数が前回より大きく減ったときは止まります（意図した変化なら `--accept-diff`）。
- 設計の経緯は [CLAUDE.md](CLAUDE.md)・[docs-dev/](docs-dev/)・`git log` にあります。

## お問い合わせ

アプリの表示内容・データについてのお問い合わせは、アプリの「データ出典・免責」の画面にある開発者の連絡先か、このリポジトリの [Issues](https://github.com/minami610/reverse-travel/issues) へお願いします。**各交通事業者・データの公開元へ直接お問い合わせなさらないよう、お願いいたします。**

## ライセンス

このリポジトリのソースコードは [MIT License](LICENSE) です。運賃・経路のデータ、地図、Wikidata・Wikipedia・Wikimedia Commons の内容は、上の「データの出典とライセンス」に書いたそれぞれのライセンスに従います。

---

## English summary

**Michidokoro** is a static web app that shows little-known places you can reach by train and bus on a day trip from a chosen station, within a small round-trip fare budget (¥200–¥2,000).
It is built from open data: GTFS feeds from the GTFS Data Repository (gtfs-data.jp, CC0 / CC BY 4.0), places from Wikidata (CC0), descriptions from Japanese Wikipedia (CC BY-SA 4.0), photos from Wikimedia Commons (credited per photo), and maps and terrain from the Geospatial Information Authority of Japan.
All routing and fare tables are precomputed at build time; the browser only reads JSON, so it runs on GitHub Pages without a backend.
Departure coverage: Toyama, part of Ishikawa, and the Kotoden area of Kagawa. Source code is released under the MIT License.
