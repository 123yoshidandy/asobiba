# help-tabs

遊び方（ヘルプ）を、見出し（h3）ごとのタブに分ける共通の部品（Issue #70：ヘルプが縦に長すぎる）。

ゲームは静的なサイトなので、motion・sound と同じく、本体（`src/help-tabs.js`）を各ゲームにコピーして使う。

```bash
node packages/help-tabs/scripts/sync.mjs <ゲーム>          # public/js/help-tabs/help-tabs.js にコピーし、help-tabs.lock.json を置く
node packages/help-tabs/scripts/sync.mjs check <ゲーム>    # 写しが手で直されていないか、本体と同じか
node packages/help-tabs/scripts/sync.mjs check --all       # 同期したゲームをすべて
```

写しは直さず、ここで直してから同期する。ゲームへの当て方は [docs/help-tabs.md](../../docs/help-tabs.md)。

## 使い方

```html
<div class="help-body" data-help-tabs>
    <h2>遊び方</h2>                       <!-- 最初の節より前は、タブの上にいつも見せる -->
    <h3>目的</h3><p>…</p>
    <h3 data-tab="手番">手番の流れ</h3><p>…</p>   <!-- data-tab でタブの名前を短くする -->
    <h3 data-tab="手番">戦闘</h3><p>…</p>         <!-- 同じ名前が続けば1つのタブにまとめる -->
</div>
<script type="module" src="./js/help-tabs/help-tabs.js"></script>
```

遊び方もほかのシート（捨て札など）も、同じ入れ物に実行時に入れるゲームは、入れ物に `data-help-tabs-host` を付け、遊び方の中身だけを `data-help-tabs` の要素で包む。入れ物の中身が入れ替わるたびに、中の `data-help-tabs` の要素だけをタブにする。

```html
<div class="sheet-body" id="sheet-body" data-help-tabs-host></div>
<!-- 遊び方を開くとき、JS が <div class="help" data-help-tabs><h3>目的</h3>…</div> を入れる -->
```

## 決めたこと

- **読み込むだけ**：`data-help-tabs` の入れ物を、読み込んだときと、中身が入れ替わったとき（JS で `innerHTML` を入れるゲーム）にタブにする。ゲームの JS は直さなくてよい
- **共有の入れ物**：`data-help-tabs-host` は、中身に印がないとき何もしない。遊び方だけに印を付ければ、`h3` が並ぶほかのシートはタブにならない
- **節の始まり**：入れ物の直下の `h3` か、先頭が `h3` の `section`・`div`。`h4` 以下では分けない。節が2つ未満なら何もしない
- **JS が動かないとき**：HTML は元のまま全部読める（タブは画面で組み立てるだけ）
- **タブは折り返す**：横にスクロールさせて隠さず、狭い画面では2段・3段になる。高さは 44px
- **読み上げとキーボード**：`role="tablist"`・`tab`・`tabpanel`、`aria-selected`・`aria-controls`。← → で隣、Home・End で端へ。タブと同じ文の見出しは見た目だけ隠す（読み上げには残す）
- **色**：ゲームの CSS 変数（`--accent`・`--text`・`--muted`・`--panel-line`・`--line`）を使い、なければ文字の色から作る。CSS は部品が `<style id="help-tabs-style">` を1つ差し込む
- **選んだタブを覚える**：開き直しても、中身が入れ替わっても、前のタブを開く（ページを読み直すと最初に戻る）
