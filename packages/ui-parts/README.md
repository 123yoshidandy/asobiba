# ui-parts

ゲームによって使う・使わないが分かれる、画面の側の小さな部品。

| 部品 | 中身 |
|---|---|
| `animator.js` | 要素の複製を、元の位置から行き先へ飛ばす（`fly`）。`motion/`（packages/motion）の写しが隣に要る |
| `announce.js` | 画面の読み上げ。index.html の `#announce` の文だけを入れ替える（`say`・`follow`・`followLog`・`followEvents`・`resetAnnounce`）。窓が開いている間の知らせは、閉じてから読む |
| `anim.js` | 描き直しの前後の差を動かす（`snapshot`・`animateDiff`・`flyIn`）。`motion/` の写しが隣に要る |
| `base-ui.js` | 手番のゲームの画面の土台（`BaseUI`。タイトル・設定・続きから・ヒント・オンライン・結果・履歴・知らせ）。`ui.js` が継いで盤を描く |
| `blind.js` | 石を打つ盤の目隠し（`activeBlind`・`nextBlind`・`stoneVisible`） |
| `controller.js` | 端末の中の対戦（CPU 戦と2人で1台）。`createController`。強さを保存に入れ、`pause`・`resume` がある。待ったと持ち時間はない |
| `core.js` | ゲームの土台（`BaseGame`：参加者・シード・操作の記録・出来事・再現）。サーバーも読む。`random.js` の写しが隣に要る |
| `cpu-worker.js` | `cpu-thread.js` の相手の Web Worker。`game.js` の `replay` と `cpu-player.js` の `runCpuStep`・`suggest` が要る |
| `piece-motion.js` | `data-mk` などを付けた盤の駒・数字を、描き直す前後の差から動かす（`measure`・`animate`）。`motion/` の写しが隣に要る |
| `record.js` | 札のゲームの操作の記録と再現の土台（`RecordedGame`）。サーバーも読む。`random.js` の写しが隣に要る |
| `cpu-thread.js` | CPU の手とヒントを Web Worker に任せる（`createCpuThread`）。ゲームの `cpu-worker.js` が隣に要る |
| `first-steps.js` | はじめての1局だけの案内（`startFirstSteps`）。ゲームごとの値は `first-steps-data.js`（写さない） |
| `map-zoom.js` | 縦持ちのあいだ、地図（SVG）をピンチ・ボタン・ドラッグで拡大して見る（`initMapZoom(map, controls, { maxZoom, defaultZoom })`・`applyMapZoom`・`resetMapZoom`）。横持ちでは何もしない |
| `more-settings.js` | たたんだ「くわしい設定」の見出しに、いつもと違う設定を出す。`<details class="more-settings" data-move-clock>` のゲームは、持ち時間の選択（clock-ui.js が作る）も中へ移す |
| `round-recap.js` | 自分の番が来たら、前の自分の番のあとに起きたことを席ごとに1行で出す（`RoundRecap`）。`safe-storage.js`（packages/storage）の写しが隣に要る |
| `turning-points.js` | 終局のあとの見返しで、分かれ目になった手に印を付ける（`createTurningPoints`） |
| `turning-feed.js` | 分かれ目の調べを画面につなぐ（`createTurningView`）。`turning-points.js`・`turning-worker.js` と、ゲームの `turning-judge.js` が隣に要る |
| `turning-worker.js` | `turning-feed.js` が点数付けを任せる Web Worker。ゲームの `turning-judge.js` の `judgeAt` を呼ぶ |
| `draw-offer.js` | 引き分けの申し出と投了を進行に足す（`withDrawOffer`・`drawView`・`isOfferCommand`・`OFFER_FIELDS`・`OFFER_COOLDOWN`）。サーバーも読む。`clock.js`（packages/clock）の写しが隣に要る。使うゲーム：checkers・dama・janggi・xiangqi |
| `draw-offer-ui.js` | 引き分けの申し出と投了の画面側（`bindDrawOffer`・`paintDrawOffer`・`drawStatus`・`announceDrawOffer`）。index.html の `#offer-draw`・`#resign`・`#confirm-resign`・`#resign-text`・`#resign-yes`・`#draw-offer`・`#draw-offer-text`・`#draw-accept`・`#draw-decline` を読む。使うゲーム：checkers・dama・janggi・xiangqi |
| `record-copy.js` | 終局の窓の「棋譜をコピー」（`showRecordCopy(box, text)`。`box` の中の `button` と `pre` を使う）。使うゲーム：checkers・chess・dama・gomoku・reversi・shogi・xiangqi |
| `vibrate.js` | 当たり・失敗の短い振動と、切り替えのボタン（`initVibrate('<ゲーム>.vibrate')` を1回呼び、`vibrate(HIT)`・`vibrate(MISS)`）。指で触る対応端末だけで動く |

配り方は「コピーして同期」。ゲームが `public/js/` にもう持っているファイルだけをコピーする（ない所には増やさない）。写しは直さず、ここで直してから同期する。

同じ名前でゲーム独自の中身のファイル（`animator.js`・`cpu-worker.js` など）もありうる。どの部品も、lock にある・空・写しの印がある・本体と同じ中身のときだけ配り、独自のものはそのまま残す。

### base-ui.js・controller.js・core.js の使い方

3つを組で使う（手番で進み、CPU 戦・2人で1台・オンラインのあるゲーム）。

- `game.js`：`core.js` の `BaseGame` を継ぎ、`apply(seat, command)`・`current`・`options`・`state.result`（`{ winners }`）を書く
- `game-controller.js`：`createController({ Game, createGameView, runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel, saveKey, delay })` を `local` として出す
- `ui.js`：`BaseUI` を継ぎ、`super(spec)` に `local` などを渡して、`resetBoard`・`render`・`showHint` を書く。`index.html` の要素の id は `base-ui.js` が読むものにそろえる
- 隣に要るもの：`netplay/`・`motion/`・`safe-storage.js`・`cpu-levels.js`・`random.js` の写しと、ゲームの `online-config.js`・`music.js`

```bash
node packages/ui-parts/scripts/sync.mjs <ゲーム>          # 持っている部品をコピーし、ui-parts.lock.json を置く
node packages/ui-parts/scripts/sync.mjs check <ゲーム>    # 写しが手で直されていないか、本体と同じか
node packages/ui-parts/scripts/sync.mjs check --all       # 同期したゲームをすべて
```

部品を新しく使うゲームは、`public/js/` に空のファイルを置いてから `--force` を付けて同期し、`sw.js` の `PRECACHE` に足す。
