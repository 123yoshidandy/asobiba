# 三枚そろえ

重なった札を取って、同じ絵を3枚そろえて消す一人用のパズル。必ず解ける山を作る（Triple Tile Match）。

## 遊び方

- 上に札が重なっていない札だけを取れる。取った札は7つの置き場に入り、同じ絵が3枚そろうと消える
- 置き場が7枚になるとそれ以上は取れない（「待った」で戻す）。全部取り切ればクリア
- 難しさ：やさしい（6種類・約24枚）・ふつう（11種類・約45枚）・むずかしい（14種類・約63枚）
- 絵は形がすべて違う（色だけに頼らない）
- ヒント（電球）は次の1手を光らせる。「待った」は何度でも使える
- **フリープレイ**・**オンライン**（早解きレース）

## 問題の作り方

- 先に取る順を決め、その順で置き場があふれないように絵を配るので、必ず解ける
- ヒントの解き手（行き止まりを覚える深さ優先。節の数で打ち切る）で解けるものだけを出す

## CPU

- 1人用のゲームなので、CPU はオンラインの相手にだけ使う。ヒントを当て続けて解き、その手数から解き終わる時間を決める（`js/cpu-player.js`。やさしい・ふつう・つよい）

## オンライン対戦

- puzzle-kit の共通の仕組み（同じ問題を全員で解く早解きレース）。定義は `server/src/game-definition.js`

## 開発

パズルのゲームの共通部品 `packages/puzzle-kit` の写しに、このゲームの種類（`public/js/puzzles/triple-tile/`）を載せたもの。共通の部分は `packages/puzzle-kit` で直して同期する。

```bash
npm test -w games/triple-tile
npm run cpu-match -w games/triple-tile
npm run sw -w games/triple-tile
```

| ファイル | 中身 |
|---|---|
| `public/js/game.js` | このゲームの設定（名前・種類・曲・保存の名前の頭） |
| `public/js/puzzles/triple-tile/` | ロジック（`logic.js`）・画面（`render.js`）・遊び方の図（`examples.js`）・入口（`index.js`） |
| `public/js/sound/bgm.js` | BGM「札の小道」 |
