# 水道管つなぎ

マスを回して管をつなぎ、水源の水をすべてのマスに届ける論理パズル。問題はその場で作り、どの問題も答えが1つに決まる。

## 遊び方

- マスを押すと、右に 90 度回る。水の通った管は青くなる
- 水の通った管の口が、壁やふさがった側を向いていると、しずくの印が出る。盤の下に、漏れの数と水の届かないマスの数が出る
- 漏れがなく、すべてのマスに水が届いたら完成
- 大きさ：やさしい 4×4・ふつう 5×5・むずかしい 7×7
- ヒント（電球）は、まわりから向きが決まるマスを1つ直す道を示す。待ったと、最初からやり直すこともできる
- **フリープレイ**と**オンライン**（早解きレース）は、puzzle-kit のほかのパズルと同じ

## CPU

- CPU は、ヒントを当て続けて解き、その手数（直すマスの数）から解き終わる時間を決める（4秒 + 手数 × 3秒 に、強さの倍率とばらつきを掛ける）
- `npm run cpu-match` で、難しさごとに、解けることと時間を確かめる

## オンライン対戦

- puzzle-kit の共通の早解きレース。定義は `server/src/game-definition.js`

## 開発

```bash
npm test -w games/water-pipes
npm run cpu-match -w games/water-pipes
npm run sw -w games/water-pipes
node packages/puzzle-kit/scripts/sync.mjs water-pipes
```

画面は `public/` を静的に配れば動く。種類は `public/js/puzzles/water-pipes/`、曲は `public/js/sound/bgm.js`、色は `public/css/theme.css`。ほかの `public/js/` は共通部品の写し。

## 決めたこと

- すべてのマスを通る木（輪のない管）を作り、解が2つあるうちは管を組み替えて、解が1つになった形を回して出す
- 十字の管は、回しても変わらないので作らない
