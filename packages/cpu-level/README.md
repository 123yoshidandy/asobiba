# cpu-level

web-games の CPU の強さ（やさしい・ふつう・つよい）の id と、古い id の読み替え（`normalizeLevel`）です。

- id は `easy`・`normal`・`strong`。保存・部屋の設定・画面の選択から読んだ値は `normalizeLevel` を通し、3つのどれかにそろえる。知らない値（未定義・null・数値を含む）は `normal`
- 配り方は packages/random と同じ「コピーして同期」です。ゲームはビルドせずに配るので、各ゲームに写しを置きます。元はここの `src/cpu-levels.js` だけです
- 旧い id の読み替え表はゲームごとに少し違った（hard・expert・master・practice・novice・見習い・beginner の有無）。違いは `createNormalizeLevel` の引数で表し、その入出力はテスト（`test/cpu-levels.test.js`）で固定している

## フォルダ構成

- `src/cpu-levels.js`：本体
- `scripts/sync.mjs`：各ゲームへ本体をコピーし、写しが元と同じかを確かめる
- `test/`：テスト（Vitest）。読み替えの入出力と、同期のスクリプト

## ゲームの中のファイル

```
games/<ゲーム>/
  cpu-level.lock.json        同期の記録（版・場所・写しの sha256）
  public/js/
    cpu-levels.js            本体の写し（同期で置く。手で直さない）
```

service worker（`sw.js`）のキャッシュの一覧には `js/cpu-levels.js` を書いておきます。

## 使い方

`cpu-player.js` に次のように書きます。

```js
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();
```

| 引数 | 中身 |
|---|---|
| `aliases` | 旧い id → 今の id の表。既定は `STANDARD_ALIASES`（hard・expert・master → strong、practice・novice・見習い → easy）。ゲームで違うときだけ渡す。空にするなら `{}` |
| `extraIds` | 3つのほかに、そのまま通す id（ゲーム固有。hey-thats-my-fish の `greedy`、ingenious の `grow`） |

読み替えの順は、今の id → 読み替え表 → `normal`。読み替え先が知らない id なら、作るときに例外にする。

## オンラインのロビーの欄

部屋の設定で強さを選べるようにするには、画面とサーバーを組で書く。

```js
// public/js の NetplayLobby を作る所
import { cpuLevelSetting } from './cpu-levels.js';
settings: [cpuLevelSetting()],

// server/src/game-definition.js（netplay-kit の README の「CPU の強さの設定」）
const level = levelSettings(normalizeLevel);
```

`cpuLevelSetting({ key, label, labels, extraIds })` は、どれも省略できる。ゲーム固有の強さの名前は `labels` で、3つ以外の id は `extraIds` で渡す。画面の名前は `CPU_LEVEL_LABELS`。

## 写しを持たないゲーム

- puzzle-kit を使うゲーム：`cpu-player.js` が puzzle-kit の写し（`packages/puzzle-kit/client/js/cpu-player.js`）なので、そちらに同じ定義がある
- 強さの id が別のゲーム（game-2048・minesweeper・hit-and-blow・third-force）
- 読み替え表が標準と違うまま残るゲーム：ubongo（`game.js` の `normalizeLevel` が hard・expert だけを strong に読み替える。master・practice・novice・見習い は normal のまま。置き換えるなら `aliases: { hard: 'strong', expert: 'strong' }` を渡せば同じ挙動にできる）
- 強さを持たないゲーム（協力・リアルタイムなど）

## 強さの違いの1行

`mountLevelNote(ボタンを含む要素)` は、タイトルの強さのボタン（`data-level` か `data-value` が `easy`・`normal`・`strong`）の下に、選んでいる強さの違いを1行で出す。文は `CPU_LEVEL_NOTES`。開始のボタンが画面の外へ出る画面では出さない。すでに説明の欄があるゲームや、段階の意味が違うゲーム（協力の難易度など）には付けない。
