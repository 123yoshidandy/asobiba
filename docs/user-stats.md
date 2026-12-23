# 利用者ごとの記録（名前だけのログイン）

ゲームごとに、遊んだ回数・勝ち・負け・引き分けを、利用者ごとに残す。オンラインとオフライン（ローカルの CPU・ひとり）は分けて数える。オンライン対戦は、人の相手ごとの勝ち負けも残す（CPU の相手ごとは残さない）。遊んだ時間（長さ）は残さない。
1回ごとの「いつ・どのゲームを」は、別のテーブルの遊んだ履歴に残す（1.20.0〜。下の「遊んだ履歴」）。

## 決めたこと

- **ログインは名前だけ**（PIN なし）。個人で使う前提で、なりすましは受け入れる。同じ名前なら、ほかのスマホからも同じ記録になる（記録はサーバーに置く）
- **名前はロビーと同じ場所**（localStorage の `netplay.name`）に入れる。全ゲームの共通のロビーには、ログインの名前が最初から入る（ロビーで名前を変えると、ログインも変わる。名前が id なので、変えると記録は新しい名前の分から数え直しになり、今までの名前の記録は消えずに残る。入口の名前の欄は、保存した名前と違うものを入れると、そのことを知らせる）
- 名前は NFKC で揃え、前後の空白・制御文字・`|` を除き、12文字まで。英字の大文字・小文字は同じ人として扱う。ロビーの仮の名前（「プレイヤー」）は数えない
- **オンライン対戦の結果はサーバーが記録する**（netplay-kit の `RoomService` の `onMatchEnd`）。人の席だけを数える。CPU の席は記録せず、相手ごとの行にも出さない（CPU との回数・勝ち負けは、オンライン・オフラインの合計に数える）
  - 結果は、ゲームの定義の任意の `result(game, room)` があればそれ。なければ `game.result.standings`・`game.result.winners`・`ranking`・`winners`・`winner` の順に取り出す（netplay-kit の `stats.js` の `resultOf`）。取れなければ回数だけを数える
  - 順位から：全員が同じなら引き分け、いちばん上なら勝ち（同点の勝ちも勝ち）、ほかは負け。相手ごとは順位の上下で決める
  - 協力のゲーム（`{ coop: true, won }`）は全員が同じ結果で、相手ごとの記録は残さない
  - 対戦の終わりを保存できたときに、対戦ごとに1回だけ記録する（どの対戦まで記録したかを部屋に残す。保存がぶつかったやり直しでも二重にならない）。記録の失敗は対戦を止めない
- **対戦の途中で抜けた人には、その対戦の記録を付けない**（部屋の席の `left` が true。切断から CPU に替えた席も同じ）。回数・勝ち・負け・引き分け・順位を付けず、残った人の相手ごとの記録にも入れない。残った人自身の回数・勝ち負けは、これまでどおり記録する（相手が CPU に替わっても同じ）
- **ローカル対戦（CPU・ひとり）の結果は画面が送る**（`netplay/user-stats.js` の `recordResult`）。端末の待ち行列に入れてから送り、送れなければ残して、次の読み込み・通信の回復・次の結果のときに送り直す。id は同じ対戦なら同じ（シードから作る）なので、サーバーは二重に数えない
  - 1台で複数の人が交代で遊ぶ対戦は、誰の記録か分からないので送らない（人の席が1つのときだけ送る）
- 入口のページ：ログインの欄、「記録」のダイアログ（タブは「オンライン」「オフライン」「履歴」。開くと「オンライン」）、カードに小さく「3回・2勝1敗」
  - **オンライン**：みんなの順位（`GET /stats/online`）。ログインに関係なく同じ表で、ログインしていなくても見られる（読むだけ）。ゲームを選んで絞れる（既定は全ゲームの合計）。勝ちの多い順（勝ち・負けが同じなら同じ順位）で、名前・勝ち・負け・引分・回数。ログインしていれば自分の行を目立たせる（「あなた」の印）
  - **オフライン**：自分の、CPU・ひとり用の成績（ゲームごとの回数・勝ち・負け・引分）。ログインしているときだけ。分ける前の記録が残っていれば「以前の記録」として小さく添える
  - **履歴**：「すべて／オンライン／オフライン」で絞れる（月・日の一覧はサーバーで絞り、1日の1回ずつは読んだ分から選ぶ）
- **お気に入り**（入口のページ。カードの右上の ☆ で付け外しし、「★ お気に入り」で絞る。URL は `?fav=1`）
  - ログインしていなければ端末（localStorage の `portal.favorites`）だけに置く
  - ログインしていればサーバー（`USER#<名前>` の `favorites`）に置き、ほかのスマホでも同じになる。端末には写し（`portal.favorites.account`）を持ち、送れなかった変更は次に合わせるときに送る
  - ログインしているときに合わせると、ログインしていないあいだに付けたお気に入りをサーバーの分に足して送り、送れたら端末の分を空にする（ログアウトすると、端末の分だけが出る）

## 作り

| 場所 | 中身 |
|---|---|
| `packages/netplay-kit/server/stats.js` | 名前の揃え方・結果の取り出し（`resultOf`）・記録の組み立て・保存の形・メモリの保存先 |
| `packages/netplay-kit/server/dynamo-stats-store.js` | DynamoDB の保存先。`USER#<名前>` に平らな数（`on|azul|p`・`off|azul|w` など）を ADD で足し、`RESULT#<id>`（90日で消える）の印と1つのトランザクションにする。印は `RESULT_TABLE_NAME` のテーブル（`ResultTable`）に置く（下の「記録の印のテーブル」） |
| `packages/netplay-kit/server/stats-handler.js` | HTTP API：`GET /stats?name=`・`GET /stats/online`・`POST /results`（本文 `{ id, name, game, outcome }`）・`GET /favorites?name=`・`PUT /favorites`（本文 `{ name, games }`） |
| `packages/netplay-kit/server/room-service.js` | `onMatchEnd`（任意）。まとめた入口（`createUnifiedHandler`）は `STATS_TABLE_NAME` があればつなぐ（1ゲームの `createHandler` は `keyPrefix` も要る。ゲーム側の変更は要らない） |
| `packages/netplay-kit/server/dev-server.js` | `startMultiDevServer`（`npm run dev:online`）が、同じポートの HTTP で記録の API を受け持つ（メモリ） |
| `packages/netplay-kit/client/user-stats.js` | 画面側：ログイン・待ち行列・送り直し・記録の読み込み。各ゲームの `public/js/netplay/` に同期する |
| `server/src/stats-handler.js`・`server/template.yaml` | `StatsTable`（消さずに残す）・`StatsFunction`・HTTP API の `StatsApi`。対戦の `GameFunction` にも記録のテーブルの権限 |
| `scripts/portal/stats.js`・`stats-view.js` | 入口のページのログインと、「記録」の「オンライン」（みんなの順位）・「オフライン」（自分の成績） |
| `scripts/portal/favorites.js` | 入口のページのお気に入り（端末とサーバーの持ち方。画面のつなぎは `page.js`） |
| `packages/netplay-kit/server/play-history.js` | 遊んだ履歴の項目の作り方・問い合わせの確かめ・期間ごとのまとめ（`DynamoStatsStore`・`MemoryStatsStore` が使う） |
| `server/template.yaml` の `HistoryTable` | 遊んだ履歴のテーブル（`pk`・`sk`。消さずに残す。TTL なし）。`GameFunction`・`StatsFunction` に `HISTORY_TABLE_NAME` と権限 |
| `scripts/portal/history.js`・`history-view.js` | 入口のページの「記録」のタブの切り替えと「履歴」タブ（月 → 日 → 1回ずつ。オンライン・オフラインで絞る） |
| `scripts/history-backfill.mjs` | 履歴を残し始める前の数から、履歴を補う（下の「遊んだ履歴を補う」） |
| `scripts/user-stats-coverage.mjs` | オンラインの結果を取り出せるゲームを数える（全員 CPU で終わりまで進めて試す） |

記録の API の場所は、公開したページではサイトの直下の `online-url.js` の `DEPLOYED_STATS_URL`（`node scripts/set-online-url.mjs --stats <StatsApiUrl>` で書く。読めないときは `user-stats.js` の定数）。手元では `http://localhost:8787`（`?server=ws://localhost:<ポート>` ならそのポート、`?stats=` で変えられる。公開したページの `?server=`・`?stats=` は手元のサーバーだけを受け付ける）。要望のページ（`scripts/feedback/page.mjs`）も、組み立てるときに `online-url.js` の `DEPLOYED_STATS_URL` を読む

## GET /stats の返り値（1.18.0〜）

オンラインとオフラインは別々に数える。保存は `on|<ゲーム>|<p w l d>`・`off|<ゲーム>|<p w l d>`、人の相手ごとは `v|<ゲーム>|h|<名前>|<p w l d>`、最後に遊んだ時刻は `t|<ゲーム>`（1.19.0〜）。

```json
{ "name": "あお", "games": { "azul": {
    "online":  { "plays": 3, "wins": 2, "losses": 1, "draws": 0 },
    "offline": { "plays": 5, "wins": 3, "losses": 2, "draws": 0 },
    "legacy":  { "plays": 4, "wins": 2, "losses": 1, "draws": 1, "online": 1 },
    "plays": 12, "wins": 7, "losses": 4, "draws": 1,
    "vs": [ { "name": "みどり", "cpu": false, "plays": 3, "wins": 2, "losses": 1, "draws": 0 } ],
    "lastPlayedAt": 1796000000000
} } }
```

- **legacy**：分ける前（1.17.0 まで）の `p|・w|・l|・d|・o|<ゲーム>` の数。オンラインかオフラインかは分けられないので、そのまま返す（`online` はそのうちオンラインの回数）。以前の記録がなければ `null`。画面は `legacy` があるときだけ「以前の記録」として1回出す。新しい結果は足さないので、増えない
- **合計**（`plays`・`wins`・`losses`・`draws`）は online + offline + legacy。古い画面のために残した。以前あった数の `online`（オンラインの回数）は、`online.plays`（と `legacy.online`）になった
- **vs**：オンラインの、人の相手だけ（`cpu` は常に false）。CPU の相手ごとの行は、記録も返しもしない（#54）。以前に残った CPU の行（`v|…|c|…`）は、読み捨てる
- **lastPlayedAt**（1.19.0〜）：最後に結果を受け付けた時刻（ミリ秒、サーバーの時計。オンラインは対戦の終わり、ローカルは `POST /results` を受け付けたとき。端末の時計は使わない）。メモリの保存先は大きいほうを残し、DynamoDB は受け付けるたびに置き換える（サーバーの「いま」なので、後のものほど新しい）。1.19.0 より前に遊んだだけのゲームは `null`
- ゲームごとの値は、何か数があるゲームだけ入る

## GET /stats/online（オンラインの、みんなの順位）

ログインに関係なく誰でも読める、ユーザーごとのオンラインの勝ち負けの順位。入口のページの「記録」の「オンライン」タブが使う。

`GET /stats/online?game=<ゲーム>&limit=<1〜100、既定 30>` → `{ game, total, users: [{ name, plays, wins, losses, draws }], partial, at }`

- **順位**：勝ちの多い順（同じなら負けの少ない順、名前の順）。`game` を省けば全ゲームの合計。`users` は上位 `limit` 人、`total` はオンラインで遊んだ人の数（オフラインだけの人は入らない）
- **名前と数だけ**を返す（保存の項目の、ほかのもの（お気に入りなど）は返さない）。ユーザー名はもともと公開の名前
- **集計は Scan**：StatsTable は「1利用者1項目」なので、全員の分は `USER#` の項目の Scan で読む（`DynamoStatsStore.onlineTotals`）。ページは 20 回（1MB ずつ）まで。超えたら `partial: true`（読めた分だけで順位を作る）。数千人までは足りる
- **覚える**：`stats-handler.js` が集計を60秒覚える（Lambda の同じ実行環境のあいだ。ゲームを変えても読み直さない）。応答の `Cache-Control` も `public, max-age=60`。`at` は集計した時刻（サーバーの時計）
- 形の違う問い合わせ（ゲームの名前が違う・limit が範囲外）は 400
- IAM は今のまま（`StatsFunction` の `DynamoDBCrudPolicy` に Scan が入っている）。足したのはルート `StatsOnlineRoute`（`GET /stats/online`）だけ。受け付け上限は、ほかの記録の API と同じ `StatsThrottling*`

## 記録の印のテーブル（1.28.0〜）

数えた記録の印（`RESULT#<id>`）は `ResultTable` に置く。順位の Scan は StatsTable を読むので、印が同じテーブルにあると、遊んだ回数だけ読む量が増え、早く `partial` になるため。

- `RESULT_TABLE_NAME` がなければ（構成を配備していなければ）、今までどおり StatsTable に置く。コードと構成は、どちらを先に配備しても動く
- 移す作業は要らない。StatsTable の前の印は、同じトランザクションで「ないこと」を確かめ、90日で自然に消える（消えたあとは、この確かめを外してよい）
- 構成を前の版に戻すと、`ResultTable` に置いた印は使われなくなる（その間の記録を端末が送り直すと、二重に数えうる）

## 遊んだ履歴（1.20.0〜）

あとから「いつ・どのゲームを・どれだけ遊んだか」を見返すため、受け付けた結果1つにつき、人ごとに1件を `HistoryTable` に残す。

- **キー**：`pk` = `USER#<名前のキー>`、`sk` = `<受け付けた時刻のミリ秒、13桁>#<ゲーム>#<記録の id の sha1 の先頭10文字>`。時刻の順に並ぶので、新しい順・期間で Query できる
- **中身**：`at`（サーバーの時計）・`game`・`mode`（`online`／`offline`）・`outcome`（`win`／`loss`／`draw`／null）・`coop`（協力なら true。画面はクリア・失敗）・`opponents`（人の相手の名前。CPU は入れない）・`players`・`cpus`（分かれば。オンラインは部屋の席から、ローカルは `POST /results` の任意の項目）・`rid`（記録の id）・`backfilled`（補った記録なら true）
- **書くところ**：数を足すのと同じ `store.record()`。数のトランザクションが通ったとき（＝初めての記録）だけ、そのあとに別に Put する（`sk` がもうあれば書かない）。送り直し・保存のやり直しは、数と同じ印（`RESULT#<id>`）で弾かれるので、履歴も増えない
- **失敗しても数は失わない**：履歴はトランザクションに入れない。書けなければログに `history_failed` を1行残す（その1件は履歴に残らない）
- **API**（`StatsApi`。受け付け上限はほかの記録の API と同じ `StatsThrottling*`）
  - `GET /history?name=<名前>&from=<ミリ秒>&to=<ミリ秒>&cursor=<続き>&limit=<1〜200、既定 50>` → `{ name, items: [{ at, game, mode, outcome, opponents, coop?, players?, cpus?, backfilled? }], cursor }`（新しい順。`cursor` が null でなければ、付けて続きを引く。from・to は省けば全部、両端を含む）
  - `GET /history/summary?name=<名前>&by=month|day&from=&to=&mode=online|offline`（mode は省けば両方）→ `{ name, by, periods: [{ period: '2026-12' | '2026-12-07', total, backfilled, games: { <ゲーム>: 回数 } }] }`（新しい期間から。区切りは日本時間）
  - まとめは**サーバーで数える**：`at`・`game`・`backfilled` だけを Query で読み（50 ページ＝50MB まで）、期間ごとに数えて返す。スマホに全件を送らずに済み、月の一覧が1回の要求で出る。2人で1日に数十回の規模なら、読む量は小さい
  - 形の違う問い合わせ（名前なし・期間が数でない・始めが終わりより後・limit が範囲外・cursor の形が違う・by が month／day 以外）は 400
- **画面**：入口のページの「記録」のダイアログの「履歴」タブ（「すべて／オンライン／オフライン」で絞れる）。履歴は、月の一覧（月ごとの回数の棒と、ゲームごとの回数）→ 月を押すと日の一覧 → 日を押すとその日の1回ずつ（時刻（日本時間）・ゲーム・オンライン／オフライン・相手・勝ち負け）。補った記録は時刻の代わりに「補った記録」と出し、日時が正確でないことを書き添える

### 遊んだ履歴を補う（scripts/history-backfill.mjs）

履歴を残し始める前の数（`on|`・`off|`・`v|`）から、1回ずつの項目を作る（`backfilled: true`）。

- オフライン：そのゲームを実装した日時（`games/<g>/package.json` を足した最初のコミット）。オンライン：その日時から 2026-12-07 23:59:59 JST までの一様な乱数（シード付き。何度作っても同じ）
- 勝ち・負け・引き分け・結果なしの数は記録とちょうど同じ（並びは乱数）。オンラインの相手は、人の相手ごとの回数だけその人。両方の側に記録のある対戦は2人の履歴に同じ時刻で入れ、なるべく勝ち↔負けを組にする（協力は同じ結果どうし）
- `t|<ゲーム>`（最後に遊んだ時刻）がまだないものは、作った中でいちばん新しい時刻を入れる（`if_not_exists`）
- 履歴のテーブルにもうある（補ったのでない）項目の分は、数から引いてから作る（デプロイ後に遊んだ分を重ねない）

手順（デプロイして `HistoryTable` ができてから）：

1. `node scripts/history-backfill.mjs --dry-run --out <計画.json>`：まとめ（利用者ごと・ゲームごとの回数と勝ち負け、日付の範囲）を出し、計画を JSON に書く。書き込みはしない
2. `node scripts/history-backfill.mjs --write --plan <計画.json>`：計画を書く（`batch-write-item`）。`sk` がもうある項目は飛ばすので、途中で止まっても流し直せば続きから

AWS の資格情報は `AWS_PROFILE`・`AWS_REGION` で渡す（aws CLI を使う）。テーブル名は既定でスタック `web-games-online` から引く（`--stats-table`・`--history-table` でも渡せる）。

## デプロイ

みんなのオンラインの順位（`GET /stats/online`）：`npm run build:server` のあと `npm run deploy:server`。足されるのは `StatsOnlineRoute` 1つと、`StatsFunction` のコードの更新だけ（IAM・テーブルは変わらない）。入口のページは公開し直せば入る

遊んだ履歴（1.20.0）：`npm run deploy:server` で `HistoryTable`・`StatsHistoryRoute`・`StatsHistorySummaryRoute` が足され、`GameFunction`・`StatsFunction`（環境変数 `HISTORY_TABLE_NAME`）とそれぞれの実行ロール（履歴のテーブルの権限）が変わる。置き換え（Replacement）は出ないはず。テーブルの名前は `web-games-online-HistoryTable-<乱数>` なので、`web-games-cfn-deploy` の今の権限で作れる。デプロイのあとに「遊んだ履歴を補う」を流す。入口のページは公開し直せば「履歴」タブが入る（ゲームへの同期は要らない）

以下は、記録を初めて入れたときの手順：

1. netplay-kit（1.18.0）の変更をコミットし、azul・seven-wonders を同期し直す（`node packages/netplay-kit/scripts/sync.mjs games/azul`。今の写しのヘッダーは `-dirty`）
2. `npm run build:server`
3. 変更セットを作って中身を見る：`cd server && sam deploy --no-execute-changeset`
   - 足されるもの：`StatsTable`・`StatsFunction`・`StatsFunctionRole`・`StatsFunctionLogGroup`・`StatsApi`・`StatsIntegration`・`StatsGetRoute`・`StatsPostRoute`・`StatsStage`・`StatsInvokePermission`
   - 変わるもの：`GameFunction`（環境変数 `STATS_TABLE_NAME`）・`GameFunctionRole`（記録のテーブルの権限）。置き換え（Replacement）は出ないはず
4. 問題なければ実行する（`sam deploy`。`confirm_changeset = true` なので確かめてから実行される）
5. 出力の `StatsApiUrl` を `node scripts/set-online-url.mjs --stats <URL>` で `online-url.js` に書き、コミットする（ゲームへの同期は要らない。公開し直せば全ゲームと入口のページに入る）

IAM：`web-games-cfn-deploy` は、`web-games-online-*` の Lambda・テーブル・ロググループ・実行ロールと、API Gateway の `/apis/*` を扱えるので、足すリソース（HTTP API も `/apis/*`）は今の権限で作れる。変更は要らない。

## 残りのゲームへの展開

オンライン対戦の結果は、デプロイすれば全ゲーム（112 本）で記録が始まる。`node scripts/user-stats-coverage.mjs` で数えた結果（2026-11-27）：

- **取れる：88 本**（ゲーム側の作業なし）
  abalone, agricola, alhambra, azul, backgammon, bang-dice, blokus, bluff, bohnanza, brass-birmingham, calico, cant-stop, carcassonne, cartographers, cascadia, castles-of-burgundy, century, chess, citadels, coloretto, concordia, coup, draftosaurus, dune-imperium, everdell, for-sale, gizmos, go, great-western-trail, hanamikoji, hearts, hey-thats-my-fish, hive, ingenious, istanbul, jaipur, king-of-tokyo, kingdom-builder, kingdomino, lords-of-waterdeep, lost-cities, love-letter, machi-koro, modern-art, mr-jack-pocket, nimmt, no-thanks, omaroke, onitama, pokemon-card-game, port-royal, power-grid, puerto-rico, quacks, quoridor, qwirkle, ra, race-for-the-galaxy, railroad-ink, reversi, root, saboteur, sagrada, santorini, schotten-totten, scythe, sea-salt-paper, seven-wonders, seven-wonders-duel, shogi, skull, small-world, splendor, splendor-duel, star-realms, stone-age, sushi-go, takenoko, terraforming-mars, tichu, ticket-to-ride, tigris-euphrates, tokaido, tsuro, viticulture, welcome-to, wingspan, yahtzee
  - チームや役割で勝つゲーム（tichu・saboteur・bang-dice・root など）は、取れた `winners` がチームの全員を含むかを見て、違えば `result` を足す
- **取れない：19 本**（定義に `result` を足す）
  - 協力（`{ coop: true, won }`）：flash-point, forbidden-desert, forbidden-island, hanabi, pandemic, sky-team, spirit-island, the-crew, the-game
  - 勝ち負けの持ち方が違う：cockroach-poker（負けた人）, dominion, katan, lucky-numbers, mahjong, patchwork, terra-mystica, third-force, ricochet-robots, ubongo
- **試せない：5 本**（CPU だけでは終わらない。`result` が要るかを手で確かめる）：mine-blocks, panel-de-pon, set, wordle（定義に CPU がない）, puzzle-collection（作業中）

ローカル対戦の結果は、ゲームごとに次を行う（azul・seven-wonders が見本。1本ずつ独立なので、エージェントに分けられる）：

1. netplay-kit の画面側を同期する：`node packages/netplay-kit/scripts/sync.mjs games/<名前>`（`netplay/user-stats.js` が入る）
2. `sw.js` の `PRECACHE` に `'js/netplay/user-stats.js'` を足す
3. 画面（`main.js` など）で、ローカル対戦が終わったとき（オンラインでないとき、終わりに切り替わった1回）に送る
   ```js
   import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
   recordResult({ game: GAME, id: `${GAME}-${seed}`, outcome: outcomeFromWinners(winners, humanSeat, players.length) });
   ```
   - 協力・ひとり用は、クリアなら `'win'`、失敗なら `'loss'`。勝ち負けのないものは `null`（回数だけ）
   - 人の席が2つ以上（1台で交代）なら送らない
   - id は同じ対戦なら同じになるもの（シード、なければ始めた時刻を保存に持たせる）
4. 確かめる：`npm run dev:online` と画面で、ログインして最後まで遊び、入口のページに回数が出ること。オンラインは `node scripts/online-e2e.mjs <名前> --finish`（終わりまで打てるゲーム）で、両方の記録が入ること
