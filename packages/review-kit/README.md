# review-kit

終局のあとに、手順を1手ずつ見返すための共通の部品（Issue #280）。

画面に届いたビューを手数ごとに積み、‹ › で過去の局面を描く。画面だけの機能で、対局・保存・記録・通信には触れない。ゲームは静的なサイトなので、本体（`src/review-kit.js`）を各ゲームにコピーして使う。

```bash
node packages/review-kit/scripts/sync.mjs <ゲーム>          # public/js/review-kit.js にコピーし、review-kit.lock.json を置く
node packages/review-kit/scripts/sync.mjs check <ゲーム>    # 写しが手で直されていないか、本体と同じか
node packages/review-kit/scripts/sync.mjs check --all       # 同期したゲームをすべて
```

写しは直さず、ここで直してから同期する。

## 当て方

1. 写して、`node packages/pwa/tools/precache.mjs games/<ゲーム>` で `sw.js` の先読みを作り直す
2. `ui.js`
   - `this.review = createReview({ fields: ['board', 'lastMove', 'ply', …], plyOf })`：盤を描くのに使う項目のうち、手で変わるものを並べる（結果の線や地の表示のように、終局のビューにだけある項目も入れる）。`plyOf` はビューの手数（既定は `view.ply`）
   - 対局を始める所で `this.review.reset()`、`render()` で `this.review.record(view)`
   - 盤などは `this.review.apply(view)` を描く。効果音・演出・結果の窓は、今までどおり実際のビューで扱う
   - `status = this.review.status(view, !this.controller.isOnline)` が null でないときに ‹ › を出す
   - 押されたら `this.review.step(delta, fill)`。そのあと、結果の窓の予約を取り消し（`resultShown = true`）、ヒントの印を消して描き直す
   - `fill`（「続きから」の対局を、はじめから見返す）：`replayViews(Game, this.controller.game.persist(), game => createGameView(game, null))`。オンラインでは null
3. ボタンの置き場所は、盤の大きさと画面の高さが変わらない所にする
   - 対局者の欄を挟むなら、`<div class="rv-row">` の中に ‹・欄・› の順で置く（見た目は部品が入れる）
   - 作り直す帯の中なら `reviewButtonHtml(delta, status)`、HTML に置くなら `<button type="button" class="rv-btn" data-review="-1" hidden>` と `paintReviewButtons(root, status)`。押した手数は `reviewStepOf(event)`
   - ボタンは 44×44px。見た目（`.rv-btn`）は部品が入れる。帯が 44px より低ければ、上下の余白を負にする
4. 手数は `reviewLabel(status)`（「12 / 40手」）。棋譜の欄があるゲームは、欄を増やさず、見返している手に印を付ける
5. 遊び方と README に書く
