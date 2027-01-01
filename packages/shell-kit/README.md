# shell-kit

画面の流れの土台（`public/js/shell.js`）の本体。各ゲームは `ui.js` で `Shell` を継いで使う。写した `shell.js` は直さず、ここで直してから同期する。

| 本体 | 使うゲーム | package.json の `shellKit` |
|---|---|---|
| `src/loop.js` | 固定の刻みで時間が進む・1人で遊ぶゲーム（タイトル・一時停止・結果） | 書かない（`loop`） |
| `src/drag.js` | 指の操作で遊ぶ、`game.js` の `step` を進めるゲーム | `"drag"` |
| `src/table.js` | 手番で進む、オンラインで遊べるゲーム | `"table"` |

ゲームごとの違いは、`ui.js` でメソッドを上書きする（`loop.js` の「ゲームごとに上書きするもの」）。途中の保存は、`storage.js` に `saveResume` があればそれを使う。

成績（`loop`・`drag`）は、別のタブも同じ鍵に書くので、`record()` で読み直してから1局の分だけを足す（`recordStats`）。`record()` の外で `this.stats` を書き換えて保存するゲームも、`recordStats(this, () => 書き換え, { load, save, normalize: normalizeStats })` を通す。

`src/loop.js` の終わりの音は、`outcomeOf` の `won` なら勝ち、`draw` なら知らせ（`notify`）、どちらでもなければ負け。引き分けのあるゲームは `draw` を返す。

```sh
node packages/shell-kit/scripts/sync.mjs <ゲーム>
node packages/shell-kit/scripts/sync.mjs check --all
```
