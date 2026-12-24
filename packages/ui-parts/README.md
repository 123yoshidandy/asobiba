# ui-parts

ゲームによって使う・使わないが分かれる、画面の側の小さな部品。

| 部品 | 中身 |
|---|---|
| `animator.js` | 要素の複製を、元の位置から行き先へ飛ばす（`fly`）。`motion/`（packages/motion）の写しが隣に要る |
| `cpu-thread.js` | CPU の手とヒントを Web Worker に任せる（`createCpuThread`）。ゲームの `cpu-worker.js` が隣に要る |
| `first-steps.js` | はじめての1局だけの案内（`startFirstSteps`）。ゲームごとの値は `first-steps-data.js`（写さない） |
| `more-settings.js` | たたんだ「くわしい設定」の見出しに、いつもと違う設定を出す。`<details class="more-settings" data-move-clock>` のゲームは、持ち時間の選択（clock-ui.js が作る）も中へ移す |
| `round-recap.js` | 自分の番が来たら、前の自分の番のあとに起きたことを席ごとに1行で出す（`RoundRecap`）。`safe-storage.js`（packages/storage）の写しが隣に要る |
| `turning-points.js` | 終局のあとの見返しで、分かれ目になった手に印を付ける（`createTurningPoints`） |

配り方は「コピーして同期」。ゲームが `public/js/` にもう持っているファイルだけをコピーする（ない所には増やさない）。写しは直さず、ここで直してから同期する。

`animator.js` は、同じ名前でゲーム独自の中身（`playEvents` などを持つもの）もある。空・写し・本体と同じ中身のときだけ配り、独自のものはそのまま残す。

```bash
node packages/ui-parts/scripts/sync.mjs <ゲーム>          # 持っている部品をコピーし、ui-parts.lock.json を置く
node packages/ui-parts/scripts/sync.mjs check <ゲーム>    # 写しが手で直されていないか、本体と同じか
node packages/ui-parts/scripts/sync.mjs check --all       # 同期したゲームをすべて
```

部品を新しく使うゲームは、`public/js/` に空のファイルを置いてから `--force` を付けて同期し、`sw.js` の `PRECACHE` に足す。
