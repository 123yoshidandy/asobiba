# line-kit

盤の並べ物の、ゲームによらない部分の本体。盤の形と手の決まりは、各ゲームの `public/js/rules.js` に書く。写した先は直さず、ここで直してから同期する。

| 本体 | 中身 |
|---|---|
| `src/game.js` | 対局の進行（席と色・記録・引き分け・出来事）。サーバーも読む |
| `src/engine.js` | CPU の読み |
| `src/cpu-player.js` | CPU の強さと手の選び方 |

全部を写さないゲームは、`package.json` の `lineKit` に写すファイル名を配列で書く（`rules.js` が本体の読み込む関数を持たないもの）。

```sh
node packages/line-kit/scripts/sync.mjs <ゲーム>
node packages/line-kit/scripts/sync.mjs check --all
```
