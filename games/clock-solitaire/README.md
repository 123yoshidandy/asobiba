# 時計ソリティア

時計の形に並べた札を、選びながら全部めくり切る一人用の遊び。順を考えれば必ず解ける（Clock Solitaire）。

## 遊び方

- 1〜12時（A〜Q の場所）と真ん中（K の場所）の13の山に、札を表向きで配る
- 真ん中から1枚選び、次はその番号の場所の山から1枚選ぶ。全部選べたらクリア。次の山が空で札が残っていると行きづまり（「待った」で戻せる）
- 難しさ：やさしい（26枚）・ふつう（39枚）・むずかしい（52枚）
- 運だけで決まる元の遊びに、「山のどの札を次にめくるか選ぶ」決まりを足した
- ヒント（電球）は次の1手を光らせる。「待った」は何度でも使える
- **フリープレイ**・**オンライン**（早解きレース）

## 問題の作り方

- 札を矢印（山→番号の場所）と見て、残りのある山すべてから真ん中へたどれる配りだけを出す（選びきれる順がある）
- ヒントも同じ判定を使うので、選びきれる札だけを示す

## CPU

- 1人用のゲームなので、CPU はオンラインの相手にだけ使う。ヒントを当て続けて解き、その手数から解き終わる時間を決める（`js/cpu-player.js`。やさしい・ふつう・つよい）

## オンライン対戦

- puzzle-kit の共通の仕組み（同じ問題を全員で解く早解きレース）。定義は `server/src/game-definition.js`

## 開発

パズルのゲームの共通部品 `packages/puzzle-kit` の写しに、このゲームの種類（`public/js/puzzles/clock-solitaire/`）を載せたもの。共通の部分は `packages/puzzle-kit` で直して同期する。

```bash
npm test -w games/clock-solitaire
npm run cpu-match -w games/clock-solitaire
npm run sw -w games/clock-solitaire
```

| ファイル | 中身 |
|---|---|
| `public/js/game.js` | このゲームの設定（名前・種類・曲・保存の名前の頭） |
| `public/js/puzzles/clock-solitaire/` | ロジック（`logic.js`）・画面（`render.js`）・遊び方の図（`examples.js`）・入口（`index.js`） |
| `public/js/sound/bgm.js` | BGM「振り子のワルツ」 |
