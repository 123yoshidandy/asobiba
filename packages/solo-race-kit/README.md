# solo-race-kit

ひとり用のゲームを「同じ配牌・同じ盤で、全員が同時に遊んで結果を競う」オンライン対戦にする共通部品（版は `package.json` の `version`、今は 0.3.5。0.3.5：開始前（数えている間）に届いた記録を受け付けないようにした。0.3.4：端末の保存を参照するだけで例外になる端末（保存を断る設定）でも、保存せずに遊べるようにした。0.3.3：端末の途中の記録が書けないときは、消して書き直し、だめなら消したままにする（古い記録から再開させない）。0.3.2：確定が届く前に読み込み直しても、終わった局面で再開したときに確定を送る。0.3.0：残り時間の行に「ここで終える」（確認つき）を足した。手詰まりでも、今の結果で確定できる。0.2.3：切断している間と、つなぎ直して部屋に戻るまでは、記録を送らずに待ち、戻ったら送り直すようにした（`net.isReady()`。netplay-kit 1.30.0）。0.2.2：抜けた席の扱い（`leaveEffect`）を部屋の画面に伝えるようにした。0.2.1：CPU の予定を作るとき、全部の CPU の席で使い回す覚え書き `cache` を `cpu.step` に渡すようにした。0.2.0：記録の差分送りを足した（`adapter.diffLog`。長い記録のアクションのゲーム用。既存のゲームの記録の送り方は変わらない）。あわせて、CPU の予定で、1手が1秒より短いと、結果が最後の1件にまとまってしまう不具合を直した（1秒おきに残す）。0.1.2：試験が「CPU 20手の時点でまだ終わっていない」ことを前提にしないようにした（行き詰まりやすいゲームでシード次第で落ちた）。0.1.1：試験の CPU を「人間2人＋CPU」の部屋に直した）。設計と、どのゲームをどの型で入れるかは [docs/online-solo-race.md](../../docs/online-solo-race.md)。部屋・ロビー・再接続・記録は netplay-kit のものをそのまま使い、この部品は「ゲームの定義」と画面の小さな部品だけを持つ。

最初のゲームは `games/game-2048`（同じ盤で、制限時間のあいだの得点を競う）。リアルタイムのアクション（`games/brick-breaker`）は、フレームつきの操作を文字列にして、差分送りで入れた。

## 仕組み

1. 開始で、サーバーがシードを決め、全員に `deal: { seed, settings }` を配る。各人は自分の端末で、同じ配牌・盤面を遊ぶ（操作のたびにサーバーへ行かないので、遅れがない）
2. 端末は、遊んだ記録（操作の列）を、変わったときだけ2秒ごとに送る（`progress`）。サーバーはゲームの `game.js` で記録を再生して確かめ、結果（`measure`）を覚えて全員に配る
   - 前に受け付けた記録の続きだけを受ける（書き直し＝待ったはできない）。再生できない記録・長すぎる記録は断る
3. 終わった（`measure.done`）・時間切れ・あきらめたら、端末は確定（`finish`）を送る。人が全員確定するか、制限時間＋猶予（5秒）を過ぎたら終わり、順位を付ける
4. CPU は、始めるときにゲームの CPU の1手を時間に並べて、時刻ごとの結果（`plan`）を決めておく。ビューには、そのときの結果だけを出す
5. 対戦中に部屋を出た人（CPU に替えた人も）は、その時点の結果で確定する（CPU は続きを打たない。記録を引き継げないため）

シードを端末に配るので、端末を調べれば伏せた札・先の出現は分かる。不正は防がない（docs/online-solo-race.md の「伏せ情報と不正」）。

## ファイル

| 場所 | 中身 |
|---|---|
| `src/solo-race.js` | ロジック（DOM なし。サーバーの定義と画面が共有）。**adapter の形は、このファイルの先頭のコメント** |
| `src/solo-race-definition.js` | `createSoloRaceDefinition({ GameError, adapter, maxPlayers })`：netplay-kit のゲームの定義を作る |
| `src/solo-race-screen.js` | 画面の部品：`SoloRaceSession`（進め方。DOM なし）・`RaceHud`（残り時間と全員の結果の帯）・`showRaceResult`（順位の窓。選ばずに閉じたら「結果」のボタンで開き直せる） |
| `src/race-log.js` | 時間つきの操作を1本の文字列にする記録（`createRaceLog`。差分送りのアクション用。DOM なし。サーバーも読む） |
| `testing.js` | `testSoloRace({ definition, adapter })`：adapter の決まりと、オンラインの流れ（test-kit の `testOnline` と一緒に呼ぶ） |
| `scripts/sync.mjs` | `src/` の上の3つを、ゲームの `public/js/solo-race/` に写す（`solo-race-kit.lock.json`）。`race-log.js` は、`public/js/race-log.js` を持つゲーム（使い始めは空のファイルを置く）にだけ写す（`solo-race-log.lock.json`） |

## ゲームに入れる

1. `public/js/race-adapter.js` を書く（`order`・`settings`・`timeLimitMs`・`create`・`replay`・`logOf`・`measure`・`cpu.step`・`cpu.msPerStep`）。見本は `games/game-2048/public/js/race-adapter.js`
   - `replay` は、正しくない記録で投げる。game.js の `replay` が正しくない手を黙って飛ばすなら、再生した記録と渡した記録を比べて投げる
   - `measure` は数と真偽値だけ（`score`・`done`・`cleared` と、表示用の数）。文字列は配られない
2. `node packages/solo-race-kit/scripts/sync.mjs <ゲーム>`（netplay-kit の画面側の写しも要る。なければ `node packages/netplay-kit/scripts/sync.mjs games/<ゲーム> --client-only`）
3. `server/src/game-definition.js`：`export default createSoloRaceDefinition({ GameError, adapter })`
4. `public/js/online-config.js` と、画面のつなぎ `public/js/online.js`（NetplayLobby・SoloRaceSession・RaceHud・showRaceResult）。ゲームの画面には次を足す
   - 配られた盤を出す口（`beginOnline(game, session)`）と、部屋を出たときの口（`endOnline()`）
   - 操作の前に `session.canPlay()`、操作のあとに `session.changed()`。オンラインではヒント・待った・続きからの保存・ローカルの記録を止める
   - `window.__app.online` に NetplayLobby を出す（scripts/online-e2e.mjs が使う）
5. `test/online.test.js`：`testOnline({ definition })` と `testSoloRace({ definition, adapter })`
6. `npm run sw -w games/<ゲーム>`（か `node packages/pwa/tools/precache.mjs games/<ゲーム>`）、`package.json` の `portal.players` と `standards.skip` を直す
7. 確かめる：`npm test -w games/<ゲーム>`、`node scripts/online-e2e.mjs <ゲーム> --finish`、`node scripts/check-games.mjs`、`node scripts/standards.mjs --check`

## 決めたこと

- CPU の予定は対戦の始めに、CPU の席の数だけ作る（サーバーで一度に計算する）。全員が同じ配牌なので、重い読み（全探索など）の答えは `cpu.step` の `cache`（対戦ごとの Map）に局面をキーにして覚え、席の間で使い回す。見本は `games/video-poker/public/js/race-adapter.js`
- netplay-kit の既存の型（③早解き）に乗せ、netplay-kit は直さない。部屋・ロビー・CPU を足す・再接続・再戦・user-stats（`result` は席ごとの `ranks`）はそのまま
- 記録は、既定では毎回まるごと送る。記録の上限は `adapter.maxLogChars`（既定 16000 字）
- **差分送り（`adapter.diffLog: true`）**：長い記録（アクション。毎フレームの操作）のゲーム用。端末は、サーバーが受け付けた長さ（ビューの `accepted`）からの続きだけを `{ type, from, add }` で送る。`add` が `DIFF_CHUNK`（12000 字）を超えるときは、その大きさごとの `progress` に分け、最後が `progress`/`finish`。サーバーは `from` が受け付けた長さより先なら断り、重なる分（`from` が手前）は前の記録と同じなら受け流す（届く順や、送り直しがずれても受け付けるため）。まるごと（`log`）で送ってもよい。1回に届くメッセージの上限は、差分送りのゲームでは `min(maxLogChars, DIFF_CHUNK) + 512`（API Gateway の1フレーム 32KB に収める）
  - 記録は**文字列**にする（前の記録が次の記録の頭になる。時刻は前の操作との差で持つ）。部屋は1項目（DynamoDB の 400KB 以下）に保存されるので、人数 × `maxLogChars` を 300KB ほど以下にする
  - 操作のない間も時間が進むゲームは、`logOf(game)` が今の時刻までの進みも記録に入れる（再生が同じ時刻まで進められるように。何度呼んでも増えない）
  - 分けて送るときに、1 操作の途中で切らない口：`adapter.logBoundary(log, from, to)`（任意。切ってよい最も後ろの位置を返す）
  - `testSoloRace` が、差分の受け付け・重なりの受け流し・先を飛ばした差分と書き直しの拒否・確定を、`diffLog` のゲームに自動で試す
- **乱数を使わないゲーム（`adapter.seedless: true`）**：盤が設定だけで決まるゲーム用の印。`testSoloRace` が、どのシードでも同じ盤になることを確かめる（印がなければ、シードごとに違う盤になることを確かめる）
- 試験の道具（test-kit の picker・online-e2e）が手を選べるように、定義の `cpu.step` は「CPU にした人の席の記録を 30 手のばした操作」を作る。本物の部屋では CPU に予定があるので、打たない
- 同じ結果（点と、その点になった時刻）の人は同じ順位
