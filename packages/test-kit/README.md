# test-kit

ゲームの `test/` で使う、共通のテストと道具。ゲームに写さず、workspace の依存として読み込む（`package.json` の `devDependencies` に `"test-kit": "*"`）。

各ファイルの先頭のコメントに、引数の意味とゲームごとの差の渡し方を書いている。

## 中身（`exports`）

| 読み込み | 主な export | 確かめること・使いどころ |
|---|---|---|
| `test-kit/pwa.js` | `describePwa(publicDir, { css, pending })`、`CHECKS` | service worker の先読み、manifest、アイコン |
| `test-kit/online.js` | `testOnline({ definition, suggest, pick, ... })`、`randomKeysIn` | オンライン対戦の部屋で、始めて終局まで遊ぶ・再接続・退出・観戦・ビューにシードがないこと |
| `test-kit/picker.js` | `createMovePicker({ definition, suggest, pick })` | 部屋の状態から、その席が打てる一手を選ぶ。vitest に頼らない（`scripts/online-e2e.mjs` も使う） |
| `test-kit/fast-forward.js` | `withFastForward(definition)` | 時刻で進むゲームを、時計を進めずに終局まで打つための包み。操作の `advance`（刻み）の分だけ早送りする。本番の定義には早送りを入れない |
| `test-kit/resume.js` | `describeResume({ Controller, loadSaved, ... })`、`createMemoryStorage` | 「続きから」の保存・読み込み・壊れた保存 |
| `test-kit/undo.js` | `describeUndo({ Controller, definition, ... })` | 「待った」（CPU 戦で人は1人） |
| `test-kit/hint.js` | `describeHint({ makeGame, suggest, step, ... })` | おすすめの手だけで最後まで進むこと、状態が変わらないこと |
| `test-kit/tsume-page.js` | `createTsumePage()` | 詰め問題の画面を、DOM の代わりの部品の上で動かす道具 |

## `exports` にないファイル

- `leave.js`（`checkLeaveRestore`・`LEAVE_POINTS`）：`online.js` が内部で使う
- `solo-restart.js`（`testSoloRestart`）：ひとり用ゲームの「最初から」と記録のテスト。相対パス（`../../../packages/test-kit/solo-restart.js`）で読み込む。`document` の代わりを用意するので、`ui.js` より先に import する

## 使い方

```js
// games/<名前>/test/pwa.test.js
import path from 'node:path';
import { describePwa } from 'test-kit/pwa.js';

describePwa(path.join(import.meta.dirname, '..', 'public'));
```

```js
// games/<名前>/test/online.test.js
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });
```

## test-kit 自体のテスト

`npm test -w packages/test-kit`
