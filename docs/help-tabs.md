# 遊び方のタブ（Issue #70）

遊び方が縦に長すぎるので、見出し（h3）ごとのタブに分ける。共通の部品 `packages/help-tabs`（[README](../packages/help-tabs/README.md)）を各ゲームに写し、HTML に印を付けるだけで、ゲームの JS は直さない。下の「当てていないゲーム」の8本を除く全ゲームが使っている。

手本にするゲーム：root（長いボードゲーム・HTML に直書き・12節を5タブにまとめた）、love-letter（短いカードゲーム・help.js が JS で中身を入れる）、sudoku（puzzle-kit のパズル）。

## 新しいゲームに当てる手順

1. **写す**：`node packages/help-tabs/scripts/sync.mjs <ゲーム>`（`public/js/help-tabs/help-tabs.js` と `help-tabs.lock.json` ができる）
2. **入れ物に印**：節（`h3`）が直下に並ぶ要素に `data-help-tabs` を付ける
   - 直書き：`<div class="help-body" data-help-tabs>`
   - JS で入れる：中身を入れる先（`$('help-content').innerHTML = …` の `#help-content` など）。JS が中身全体を1つの `div` で包んで入れているなら、`help.js` の文字列の外側の包みを外す（部品は、読み込んだときにある入れ物の直下しか見ない）。`<section><h3>…` の形はそのままでよい
   - `h3` がない・節が1つだけなら、タブにはならない（何もしなくてよい）
   - **節の外の要素が並ぶとき**：`<section>` で節を並べる形や、`.sheet-body` の直下に節と「閉じる」ボタンなどが並ぶ形は、入れ物そのものに印を付けず、**節だけを包む `div` を足してそこに印を付ける**。入れ物に付けると、最後の節より後ろの要素（閉じるボタンなど）が最後のタブの中に入ってしまう
   - **遊び方とほかのシートが同じ入れ物を使うとき**（forbidden-island・pandemic・pokemon-battle：`openSheet()` が `#sheet-body` に、遊び方も捨て札・戦術ルールの編集なども入れる）：入れ物に `data-help-tabs` を付けると、`h3` が並ぶほかのシートまでタブになる。入れ物には **`data-help-tabs-host`** を付け、遊び方の中身だけを `<div class="help" data-help-tabs>…</div>` で包んで入れる。部品は入れ物の中身が入れ替わるたびに、中の `data-help-tabs` の要素だけをタブにする（印のないシートはそのまま）
     ```html
     <div class="sheet-body" id="sheet-body" data-help-tabs-host></div>
     ```
     ```js
     export const HELP_HTML = `<div class="help" data-help-tabs><h3>目的</h3>…</div>`;
     ```
3. **読み込む**：`</body>` の前の `main.js` の行のすぐ下に `<script type="module" src="./js/help-tabs/help-tabs.js"></script>`
4. **先読み**：`public/sw.js` の `PRECACHE` に `'js/help-tabs/help-tabs.js'` を足す（`js/motion/motion.js` の隣）。`node packages/pwa/tools/precache.mjs games/<ゲーム>`（puzzle-kit のパズルは `npm run sw`）で作り直す。`const CACHE` は変えない
5. **タブの名前が長いとき**：節が少なくても、見出しが長いもの（全角7字以上、括弧付き：「手番にできること（どれか1つ）」など）は、`data-tab` で短い名前（6字まで。例：手番・終わり・動き）を付ける。見出しはタブの中の小見出しとして残る。隣の節と同じ名前にするとタブがまとまるので、「終わり」はその遊び方にほかの「終わり」がないときだけ使う（azul は「ラウンド終了」「ゲーム終了」）
6. **タブが多いとき（8つ以上）**：`h3` に `data-tab="短い名前"` を付け、続く節を同じ名前でまとめて **3〜6タブ** にする。名前は2〜6字ほど（例：目的・準備・手番・得点・カード・操作）。まとめた節の見出しは、タブの中の小見出しとして見える
   - 例（root）：目的＋地図 →「目的」、手番＋移動＋戦闘 →「手番」、工作＋支配のカード →「工作・カード」、陣営4つ →「陣営」、操作
   - JS で入れる側は、`help.js` の文字列の `<h3>` に `data-tab` を書く
7. **文の中身は変えない**（タブにするだけ。言い回しの手直しは別の Issue）

## 気をつけること

- 入れ物の直下の子を、タブの中へ動かす。ゲームの JS が `#help-diagram` のような id で中の要素を探すのは問題ないが、`.help-body > p` のように直下を前提にした選び方があれば知らせる
- `h3` を `h2` や `strong` で書いているゲームは、節の始まりとみなされない。見出しを `h3` に直してよい（見た目が変わるなら CSS もそのゲームの中で合わせる）
- ダイアログの高さはタブごとに変わる（短いタブでは低くなる）。気になるゲームがあれば知らせる（部品側で直す）
- 写し（`public/js/help-tabs/help-tabs.js`）は直さない。部品を直したいときは知らせる
- 写しが元と同じかは、`scripts/check-games.mjs`（`COPIED_PARTS`）が確かめる

## 確かめ方

```bash
npm run test:game -- <ゲーム>                          # describePwa は、js/ の直下のファイルが PRECACHE にあるかを見る（js/help-tabs/ などの下は check-games.mjs が見る）
node scripts/standards.mjs --check <ゲーム>
node packages/help-tabs/scripts/sync.mjs check --all
node scripts/layout-check.mjs <ゲーム>...              # タイトル画面のはみ出しなど（遊び方は開かない）
```

`sync.mjs <ゲーム>` は **1度に1本ずつ** 渡す（複数並べるとエラーで止まる）。何本も流すときは、シェルの `for` で1本ずつ流し、終了コードを見る。

画面は、ヘッドレス Chrome でスマホ縦（幅 375）にして遊び方を開き、次を見る（組の中で2〜3本だけ撮る）：

- `dialog[open] [role=tablist]` がある・`[role=tabpanel]` で見えているのは1つ
- `document.documentElement.scrollWidth <= innerWidth`、ダイアログの `scrollWidth <= clientWidth`
- コンソールにエラーがない

`packages/netplay-kit/tools/chrome.mjs` の `openPage` は、`launchChrome()` の戻り値のもの（`const chrome = await launchChrome(); const page = await chrome.openPage(url);`。直接 import する関数ではない）。画面を 375×667 のスマホにする（`--window-size` は幅 500 で描かれることがあるので使わない。幅は `scrollWidth` と `innerWidth` で確かめる）。`launchChrome()` の既定のポート 9333 も、使う前に空きを確かめる。

ゲームを配る簡易サーバーを自分で書くときは、`.mjs` に `text/javascript` の MIME を返す（返さないと、`sound/engine.mjs` などのモジュールが読み込まれず、画面が動かない）。

## 当てていないゲーム

| ゲーム | 理由 |
|---|---|
| katan | 遊び方に独自の10タブがすでにある |
| ubongo・wordle・pokemon-ierukana | 遊び方が短く、`h3` がない |
| dominion・spirit-island | 遊び方が `details` の開け閉めで分かれている |
| mine-blocks | 遊び方がデモ付きのスライド |
| panel-de-pon | 遊び方が短く、入れ物が実行時に作る重ね画面 |
