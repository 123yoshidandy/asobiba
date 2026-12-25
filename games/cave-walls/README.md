# どうくつ見通し

数字から見通せるマスの数を手がかりに、岩を塗って洞窟の形を見つける論理パズル（Cave／Corral）。

## 遊び方

- マスを塗って岩にし、残りを洞窟にする。数字のマスは、いつも洞窟
- 数字は、そのマスから縦と横にまっすぐ見通せる洞窟のマスの数（自分も数える）。岩の先は見えない
- 洞窟は、ひとつながり
- 岩は、どのかたまりも盤の端につながる（ななめは数えない）
- 下の「岩」か「・（洞窟）」を選んで、押すかなぞる
- ヒント（電球）は、次に決まるマスと理由を出す。「待った」は何度でも使える
- 難しさ：やさしい（5×5。数字だけの理屈で解ける）・ふつう（7×7。つながりの理屈が要る）・むずかしい（8×8。仮に置いて確かめる理屈が要る）
- **フリープレイ**・**オンライン**（早解きレース）

## 問題の作り方

- 全部が洞窟の盤から、端か岩のとなりを、洞窟が分かれないように岩にしていき、洞窟の全部のマスに数字を書いてから、理屈で解けるまま数字を減らす
- 理屈だけで解けるので、答えは必ず1つ。問題はシードからその場で作る（番号の同梱はしない）

資料：[GM Puzzles: Cave Rules](https://www.gmpuzzles.com/blog/?p=398)、[Logic Masters Wiki: Caves](https://wiki.logic-masters.de/index.php/Caves/en)

## CPU

- 1人用のゲームなので、CPU はオンラインの相手にだけ使う。ヒントを当て続けて解き、その手数から解き終わる時間を決める（`js/cpu-player.js`。やさしい・ふつう・つよい）

## オンライン対戦

- puzzle-kit の共通の仕組み（同じ問題を全員で解く早解きレース）。定義は `server/src/game-definition.js`

## 開発

パズルのゲームの共通部品 `packages/puzzle-kit` の写しに、このゲームの種類（`public/js/puzzles/cave-walls/`）を載せたもの。共通の部分は `packages/puzzle-kit` で直して同期する。

```bash
npm test -w games/cave-walls
npm run cpu-match -w games/cave-walls
npm run sw -w games/cave-walls
```

| ファイル | 中身 |
|---|---|
| `public/js/game.js` | このゲームの設定（名前・種類・曲・保存の名前の頭） |
| `public/js/puzzles/cave-walls/` | 理屈と問題作り（`logic.js`）・画面（`render.js`）・遊び方の図（`examples.js`）・入口（`index.js`） |
| `public/js/sound/bgm.js` | BGM「しずくの灯り」 |
