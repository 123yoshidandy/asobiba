# controller-kit

ローカル対戦の進行役（保存・続きから・待った・CPU の番）の、ゲームによらない部分の本体。各ゲームの `public/js/game-controller.js` は、ゲームの部品（`game.js`・`game-view.js`・`cpu-player.js`）と保存の名前を渡すだけにする。写した先は直さず、ここで直してから同期する。

| 本体 | 中身 |
|---|---|
| `src/duel-game-controller.js` | 2人用の盤（CPU 戦と2人で1台）。待ったと持ち時間がある。`cpuMoveMs`（CPU が打つまでの間）と `undoBy`（`turn`：番ごと、`command`：手ごと）で違いを決める |
| `src/table-game-controller.js` | 人1人と CPU の卓。待ったと持ち時間はなく、強さを保存に入れる |
| `check.js` | 進行役の共通の検査（保存・再開・壊れた保存・決着・待った）。写しを使わないゲームのテストからも読む |

写すファイル名は、ゲームの `package.json` の `controllerKit` に配列で書く。

```sh
node packages/controller-kit/scripts/sync.mjs <ゲーム>
node packages/controller-kit/scripts/sync.mjs check --all
```

同じ流れに収まらない進行役（独自の時計・協力・1手ずつの演出があるもの）は、各ゲームに置いたままにする。
