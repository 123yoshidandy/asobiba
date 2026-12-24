# オンライン対戦の作り

オンライン対戦は、共通部品 `packages/netplay-kit` に部屋の仕組みをまとめ、ゲームは「ゲームの定義」を差し込む作りにしている。仕様の全文は [packages/netplay-kit/README.md](../packages/netplay-kit/README.md)（定義の項目・`ctx` の道具・メッセージ・NetplayClient）。サーバーを1つにまとめた経緯と AWS の手順は [server-merge.md](server-merge.md)、利用者ごとの記録は [user-stats.md](user-stats.md)。ここでは、ゲームを作る人が知っておく構成と決まりだけを書く。

## 構成

```
画面（ゲーム）            共通部品                        サーバー（全ゲームで1つ）
public/js/netplay/   →   netplay-client / lobby   →   server/src/handler.js（createRouter）
                                                          └ games/<名前>/server/src/game-definition.js を、
                                                            つながったゲームだけ読み込む
```

| 場所 | 役割 |
|---|---|
| `packages/netplay-kit/server/` | 部屋の処理（`room-service.js`）・入口（`router.js`・`handler.js`）・保存（`dynamo-store.js`・`memory-store.js`）・手元のサーバー（`dev-server.js`）・記録（`stats.js` ほか）・テストの道具（`testing.js`） |
| `packages/netplay-kit/client/` | 画面側。`netplay-client.js`（通信）・`netplay-lobby.js`（入口とロビーの画面）・`user-stats.js`（記録）。ゲームに写す（[architecture.md](architecture.md) の「共通部品の写し」） |
| `games/<名前>/server/src/game-definition.js` | そのゲームの「ゲームの定義」。ルールのコードは画面側の `public/js/` から import する |
| `server/` | 全ゲームのサーバー。`src/handler.js` が `createRouter({ loadGame })`、`template.yaml`（API Gateway の WebSocket・Lambda・DynamoDB）、`samconfig.toml` |
| `public/js/online-config.js` | `GAME`（フォルダ名）と、`getServerUrl`（`await createServerUrlGetter(GAME)`）だけ。URL は書かない |
| `online-url.js`（リポジトリの直下） | 配備先の URL を書く、全ゲームで1か所のファイル。`build-site` が `_site/online-url.js` に写す |

- 接続は `wss://<API>/prod?game=<名前>`。`$connect` で名前を確かめ（知らない名前は 400）、`GAME#接続ID` に記録する。`?game=` は、部屋を作るときの既定のゲームとして使う
- 部屋のキーは `ROOM#部屋番号` で全ゲーム共通。部屋のレコードの `gameName` が、その部屋のゲームの正になる（部屋はゲームに縛られない。ホストが「別のゲームで遊ぶ」で変えられる）
- `loadGame(名前)` は `import()` で定義を返す。esbuild の `--splitting` で、ゲームごとに別のファイルになる（`scripts/build-server.mjs`。束ねたあと、定義のあるゲームがすべて chunk になったかを確かめる）

### 3つの型

| 型 | 進め方 | 実例 |
|---|---|---|
| ①サーバーがゲームを進める | 操作をサーバーへ送り、サーバーが `applyCommand` して各席にビューを配る。サーバーは操作の記録だけを保存し、`replay` で再現する | 手番制のゲームの多く（azul・dominion・lucky-numbers など） |
| ②中継 | 各端末でゲームを進め、サーバーは攻撃や盤面のスナップショットを中継するだけ。盤面を検証しないので、不正は防げない | panel-de-pon |
| ③早解き | 全員に同じシードの問題を配り、解いた順をサーバーが判定する | mine-blocks、puzzle-kit のパズル |
| ④同じ盤で競う（ひとり用のゲーム） | 全員に同じシードを配り、各端末が手元で遊んで操作の記録を送る。サーバーは `game.js` で記録を再生して結果を決める。仕組みは `packages/solo-race-kit`、設計は [online-solo-race.md](online-solo-race.md) | game-2048 などのひとり用のゲーム23本 |

リアルタイムのゲームを①で作ると、通信量と遅延が大きくなる。型は、ゲームごとに決める。

## ゲームの定義

主な項目（全項目は netplay-kit の README）：

| 項目 | 内容 |
|---|---|
| `minPlayers`・`maxPlayers`・`allowCpu` | 人数と、ロビーで CPU を足せるか |
| `minHumans` | 開始に必要な人間の数（既定 2）。オンライン対戦は人間同士で、CPU は人数合わせ（人間1人＋CPU では始められない）。ひとり用の同時競争は 1 を宣言する |
| `settings` | ロビーの設定（`defaults`・`validate`）。CPU の強さなど |
| `create({ players, settings, random, ... })` | 対戦を始める。シードは `random()` から作る |
| `persist(game)`・`restore(saved)` | 保存する形（参加者・シード・操作の記録）と、記録からの再現 |
| `view(game, seat)`・`spectatorView(game)` | 席ごとのビューと、観戦者のビュー |
| `actions` | 操作ごとの処理。`handle(ctx)` の中で、検証して `game.applyCommand` を呼ぶ |
| `isOver`・`result` | 終局の判定と、記録に使う結果 |
| `cpu` | `needsStep`・`step`・`progress`（手数が増えなければ止める） |
| `onPlayerGone`・`deadline`・`onDeadline` | 抜けた席・時間切れ |

- `ctx`（操作に渡る道具）には、`game`・`seat`・`message`・`now()`・`random()`・`reject(理由)`・`ignore()`・`reply`・`broadcast` などがある
- **`reject` は、`game` を変える前に呼ぶ。** 保存はしないが、ビューは変えたあとの状態で作られる
- 端末から届いた操作は、決まった種類と項目に絞って `applyCommand` に渡す。サーバーだけが記録する操作（代行の `proxy` など）は、端末から送れないようにする
- 古い操作・届く順のずれた操作は `ctx.ignore()` で黙って捨てる。`matchId` が今の対戦と違う操作は（`when: 'any'` の操作でも）自動で捨て、対戦中だけの操作（既定）は対戦の外でも捨てる

## 部屋とロビー

- 入口とロビーの画面は、全ゲーム共通の `NetplayLobby`（`netplay-lobby.js`）を使い、ゲームごとに作らない（例外は、独自の画面を持つ mine-blocks・panel-de-pon・wordle の3本）。名前・部屋を作る・参加できる部屋の一覧・参加者・CPU の追加と外す・設定・開始・再戦・招待URL・退出の確認・再接続を、`body` の上に重ねて出す
- 部屋番号は数字4桁で、画面には出さない。部屋はすべて公開で、一覧（待っているロビー・満員でない・人がつながっている部屋）から入る。招待URLの中に部屋番号が入る。待っている部屋がなければ、名前がわかっているときはそのまま部屋を作る
- 席に座るときの再接続は、保存した token で同じ席に戻る。部屋は最後の操作から2日（`roomTtlSeconds`）で消える。「オンラインで遊ぶ」を押したときも、参加情報があれば先に前の部屋へ戻るのを試す（入口の「戻る」では退出しない）
- 切れたことは、close の知らせのほか、ping の返事が10秒ないことでも見分けて、つなぎ直す。切れている間は操作を送らない（送り残しのあるゲームは `net.isReady()` を待つ）
- ロビー（対戦後も含む）で切断したままの人は、切断から `disconnectGraceMs`（既定30秒）がたつと、ホストが「外す」で席を空けられる
- ホストは「退出していない最初の人間」。対戦中・対戦後に抜けた人は `left: true` で席を残すので、**参加者は配列の位置ではなく `seat` で引く**
- 観戦は、定義に `maxSpectators` と `spectatorView` を書いたゲームだけ。観戦者は誰の席でもない公開のビューだけを受け取る。入口はロビーが自分で出す（「〇〇の部屋を観戦する」）。設定によって観戦の画面がないゲームは、`canSpectate(settings)` で断る
- ゲームの側でする配線：
  - タイトルの「オンラインで遊ぶ」→ `open()`、起動時に `boot()`（招待URLと前回の部屋）、ホーム → `confirmLeave()`、結果の「もう一度」→ `rematch()`
  - 受け取る `controller` は、ローカルと同じ `getView()`・`send()` を持つ。UI が `controller.game` や保存の中身に触っていると、オンラインで壊れる。席はビューから取る
  - オンラインでは、ヒントと待ったを隠し、途中経過の保存をしない。`window.__app.online` を出す（`online-e2e.mjs` が使う）
- 接続先は `resolveOnlineServerUrl({ game, deployed })`。`?server=`（公開したページでは手元のサーバーだけ）→ 手元（`ws://localhost:8787`）→ 配備先の順で選び、`?game=` を付ける。配備先が空で手元でもなければ `null`。ゲームは「オンラインで遊ぶ」を隠し、一覧の「オンライン」の印も付かない
- 配備先は、サイトの直下の `online-url.js`（`globalThis.DEPLOYED_SERVER_URL`）に1か所だけ書く。ゲームの `online-config.js` は `await createServerUrlGetter(GAME)`（`netplay-lobby.js`）で、`js/netplay/` から3つ上の `online-url.js` を読み込む。GitHub Pages では `/asobiba/online-url.js`。次の決まりを壊さない：
  - ビルドなし・ゲーム1本だけを配る手元（`python3 -m http.server` など）では、`online-url.js` がない。手元（localhost・`file:`）と `?server=` のときは読みにいかず、読めなくても止まらずに「配備先なし」になる
  - service worker は同じサイトの読み込みをすべてキャッシュし（`sw-core.js`）、ページが読んだファイルも先に入れるので、最初に開いたあとは、オフラインでも `online-url.js` は読める。ゲームごとの `PRECACHE` には書かない
  - 普通の `<script>` で読むゲーム（mine-blocks）は、`index.html` が `../online-url.js` を先に読み、`globalThis.DEPLOYED_SERVER_URL` を使う（export を使わないのは、このため）

## CPU の引き継ぎ

対戦中に抜けた人の席は、CPU が代わりに続ける。何もしないと、その人の番（全員が同時に選ぶゲームなら、その人の選択）を待って止まる。

```js
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

onPlayerGone: cpuTakesOver(), // 切断は戻ってくるかもしれないので待つ。終局後も何もしない
```

`isOver`（終局の見方。省略すると `game.isOver`。メソッドでもプロパティでもよい）と `cpuLevel`（CPU にした席の強さ）は引数で渡せる。記録にも CPU を写すなど別の処理が要るゲームは、`onPlayerGone(ctx, { seat, reason })` を自分で書く。仕様は netplay-kit の README の「CPU の引き継ぎ」

- 切断したまま戻らない席は、切断から30秒（定義の `disconnectGraceMs`）たつと、残った人が画面の通知「CPUに替える」で替えられる。サーバーはその席を `reason: 'left'`（と `takeover: true`）で `onPlayerGone` に渡すので、ゲームは上の書き方のままでよい（切断で何もしない書き方を変えない）。仕様は netplay-kit の README の「切断した席」

- `persist` が `isCPU` を保存していること、ルールが `isCPU` を見ていないこと（記録の再現がずれない）を確かめる
- 代行の操作も記録する（dominion は `proxy` という操作で、記録に残す）。端末から `proxy` を送れないようにする
- 対戦の抜け方の扱いはゲームごと。CPU が引き継がないゲームは、定義に `leaveEffect: 'forfeit'`（抜けた人の負け）か `'stop'`（引き継がずに抜ける）を書く。投了のある2人戦（将棋・チェス・囲碁・五目並べ）は `'resign'` で、自分で部屋を出たら投了にし、切断した席を替えたときは CPU が引き継ぐ（`cpuTakesOver` の `onLeave`）。投了のない2人専用の対戦で同じ扱いにするなら `'lose'`。ゲームのルールは変えず、部屋の側が出た人の負けで対戦を終え、残った人に決着の窓を出す（netplay-kit の README の「退出で決着」）。共通ロビーの確認の文と、切断の通知のボタンがそれに合わせて変わる

## 隠れた情報をビューに入れない

- ビューには、その席から見てよい情報だけを入れる。相手の手札・山札の並びは枚数だけ
- **シードや乱数の状態（`seed`・`rng` など）をビューに入れない。** 端末で山札の並びや先のダイスの目を計算し直せてしまう。`testOnline` が、各席と観戦者のビューを調べて落とす
- 隠れた情報も先の乱数もないゲーム（先手を決めるだけ）は、定義に `perfectInformation: true` を書いて外す。名前がたまたまシードと同じ値（例：食べ物の「種子」）は、`notRandomKeys: ['food.seed']` のように場所の終わりの部分を書いて、その場所だけを外す
- CPU の判断が公開の情報だけを使うなら、ヒントをビューに入れても漏れない
- 相手が付けた名前は、`innerHTML` に入れる前にエスケープする

## 時間切れ

- Lambda はタイマーを持てない。定義の `deadline(game, room)` が期限の時刻（なければ `null`）を返し、届いたメッセージ（`ping` を含む）のたびに確かめて、過ぎていれば `onDeadline(ctx)` が呼ばれる
- 手番の開始時刻（`turnStartedAt`）はサーバーの時刻で記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする。例は chess の `game-definition.js`（持ち時間）
- 端末は、相手の時計が 0 になったら `ping` を送って、サーバーに期限を確かめさせる
- 画面は、サーバーの時刻を `net.serverNow()` と `toLocalTime()` で端末の時刻に直して表示する

## 記録の送り方

- **オンライン対戦の結果は、サーバーが記録する。** 対戦の終わりを保存できたときに、`onMatchEnd` が1回だけ呼ばれ、人の席の結果を書く（CPU の席は数えない）。結果は定義の `result(game, room)`、なければ `game.result` の `standings`・`winners` などから取り出す
- **ローカル対戦（CPU・ひとり）の結果は、画面が送る**（`netplay/user-stats.js` の `recordResult`）。端末の待ち行列に入れてから送り、送れなければ送り直す。id は同じ対戦なら同じ（シードから作る）なので、二重に数えない
- 保存の形・API・履歴・お気に入りは [user-stats.md](user-stats.md)

## メッセージの届く順番

- 試合の終わりは、最後のビュー（`state`）が先、`lobby`（`ended`）があとに届く。画面は、どちらが先に届いても動くように作る（最後の `state` を保存し、どちらを受けても「終わっていれば結果を出す」を呼ぶ）
- 操作ごとに別の Lambda が送るので、続けて操作すると古いビューがあとから届くことがある。`lobby` と `state` に付く部屋の版（`version`）で、NetplayClient が古いものを捨てる
- 部屋にいて `lobby`・`state` が10秒届かなければ、NetplayClient が版を添えた `ping` で取り直す。手元のサーバーではほぼ同時に届くが、AWS では時間差が出る
- 中継型は、つなぎ直した時点で進んでいた対戦を途中から再開しない（盤面がずれる）。①の型は `replay` でいつでも戻れる

## テストと確かめ方

- `test/online.test.js` で `testOnline({ definition, suggest })`（`test-kit/online.js`）を呼ぶ。部屋の作成・CPU で人数を埋めて開始・ビューが JSON で変わらない・token が漏れない・手番でない操作と代行を断る・人どうしで終局まで・再接続・抜けた席を CPU が引き継いで終局まで・ビューにシードが入らない、を確かめる。`suggest` の形が違うゲームは、渡さずに定義の CPU で手を選ばせる
- 定義を通した単体のテストは `test/game-definition.test.js`。ほかの人の手札が入らないことなど、ゲーム固有の確かめは1つ足す
- 手元のサーバー：`npm run dev:online`（`scripts/dev-online.mjs`。全ゲームを1つのポートで。既定 8787。`PORT` で変える）。画面は `?server=ws://localhost:<ポート>` でつなぐ
- 2人の画面の通し試験：`node scripts/online-e2e.mjs <ゲーム> --moves 6 --shots <フォルダ>`（[testing.md](testing.md)）

## 配備

- サーバーは1つのスタック `web-games-online`（東京リージョン）。`npm run deploy:server`（`build:server` のあと `sam deploy`）で手元から、または `deploy-server.yml` で main への push から配備する（OIDC でロールを借りるので、鍵は置かない）
- `samconfig.toml` の `s3_prefix` は `web-games-online`。デプロイ用のロールはこの下しか読めない
- 配備したら、出力の `WebSocketUrl` を `online-url.js` に書く（`node scripts/set-online-url.mjs <wss://...>`）。ゲームのファイルは書き換えない。記録の API の URL（`StatsApiUrl`）は `--stats <https://...>` で同じファイルに書く
- 受け付けの上限は、`samconfig.toml` の `ThrottlingRateLimit`・`ThrottlingBurstLimit`（全ゲームの合計）と、1接続あたりの定義の `messagesPerSecond`
- HTTP API（記録・履歴・部屋の一覧・共有図鑑など）の上限は、ステージの既定が毎秒10・瞬間20（`template.yaml` の `StatsThrottling*`。`POST /feedback` と `POST /dex*` は `RouteSettings` で別の値）。超える（429 が出る）ようになったら、混むルート（`GET /rooms`・`GET /dex` など）を `RouteSettings` で分けるか、`StatsThrottling*` を上げる
- 配備した直後の十数秒は、WebSocket が 403 になることがある
