# ひとり用のゲームのオンライン（同じ配牌で競う）

いまオンライン対戦のない、ひとり用の24本（ソリティア・パズル・アクション）を、オンラインに広げるための設計。共通部品は `packages/solo-race-kit`（仕様は [その README](../packages/solo-race-kit/README.md)）、最初の1本は `games/game-2048`。部屋の仕組みの全体は [online.md](online.md)。

## 結論

- 24本のうち **23本はオンラインにできる**（pokemon-ierukana は共有図鑑の独自のサーバーを持つので外す）
- 全員に**同じシード**を配り、各人が自分の端末で同じ配牌・盤面を遊び、**記録（操作の列）をサーバーが game.js で再生して**結果を決め、順位を付ける。アクションの4本も、記録から再現できる作り（フレームと操作の記録）なので、同じ仕組みに乗る
- 新しい共通部品 `solo-race-kit` を作り、netplay-kit の既存の「③早解き」の型に乗せた。**netplay-kit は直していない**（部屋・ロビー・CPU を足す・再接続・再戦・記録・128KB の上限はそのまま）
- 試作：game-2048 を、手元のテスト用サーバーで2人＋CPU が同じ盤で遊び、記録が集まって順位が出るところまで通した

## 調べたこと

### すでにある「同じ条件で競う」実装

| 実装 | 中身 | ここで使えるもの |
|---|---|---|
| puzzle-kit（`race.js`・`race-definition.js`） | 同じ問題の組を全員で解き、合計時間で競う。問題そのものを配り、解けた盤面を送ってサーバーが `check` する。CPU は始めに解き終わる時刻を決める | 部屋の流れ・CPU の予定・カウントダウン・時間切れ（`deadline`）・抜けた人の扱い・`result` の `ranks` をそのまま手本にした |
| netplay-kit の `examples/race-game.js`（mine-blocks） | シードと開始時刻を配り、解いた順を判定 | シードを配る形 |
| panel-de-pon（②中継） | 端末で進め、サーバーは中継だけ（検証しない） | 検証できないときの割り切り |

ひとり用でオンラインがあるのは、puzzle-kit のパズル（sokoban・sudoku など）だけ。トランプのソリティアなどにはない。

### 24本の game.js：シードで決まるか・記録から再現できるか

| ゲーム | 作る | 再生 | 記録の形 |
|---|---|---|---|
| forty-thieves・golf-solitaire・klondike・monte-carlo・pyramid・spider・tripeaks・calculation・accordion・couple | `createGame({ seed, … })` | `replay({ seed, …, commands })` | 操作の配列（`{ type: 'move', from, to }` など） |
| freecell | `createGame({ number })`（問題の番号 1〜1000000） | `replay({ number, commands })` | 操作の配列 |
| video-poker | `createGame({ seed, rounds, … })`。ハンド i の山札はシードと i で決まる | `replay({ seed, commands, … })` | 操作の配列 |
| mahjong-solitaire・shisen-sho・jigsaw・wagashi-match・minesweeper | `createGame({ seed, … })` | `replay({ seed, …, commands })` | 操作の配列 |
| game-2048 | `createGame({ seed, level })` | `replay({ seed, level, commands })` | 文字列（`'URDL…'`。Z は1手戻す） |
| match-three | `createGame({ seed, mode, stage })` | `replay(seed, mode, stage, log)` | 操作の配列（時間のモードは時刻つき） |
| brick-breaker・falling-blocks・snake・pinball | `createGame(seed, …)` | `replay(seed, …, log)`（フレームごとに進める） | 入れた時刻（フレーム）つきの操作 |

**23本すべてが、シードだけで配牌・盤面が決まり、記録から同じ局面を作り直せる**（standards の必須の「記録と再現」と「シード付きの乱数」による）。だから、サーバーは記録を再生して、端末の申告に頼らずに結果を決められる。

## 型（3つ）

| 型 | 競うもの | 順位（`adapter.order`） | ゲーム（本数） |
|---|---|---|---|
| A 上がりの早さ | 同じ配牌を、制限時間（10分ほど）の中で上がる | `'clear'`：上がった人を早い順、上がれなかった人は進み（組札の枚数・取った枚数・開けたマス）の多い順 | klondike・freecell・spider・forty-thieves・calculation・accordion・pyramid・monte-carlo・couple・mahjong-solitaire・shisen-sho・minesweeper・jigsaw（13） |
| B 同じ盤の点数 | 制限時間か、決まった手数・ハンド数での点 | `'score'`：点の高い順（ゴルフは残り枚数が少ない順） | game-2048（済み）・tripeaks・golf-solitaire・video-poker・match-three・wagashi-match（6） |
| C アクションの点数 | 同じシード（同じ配置・同じ出現）で、1回のプレイの点 | `'score'` | brick-breaker・falling-blocks・snake・pinball（4） |

A と B はどれも同じ部品で、違いは adapter の `order`・`measure`・制限時間だけ。C も記録を再生して検証できるが、記録が長くなる（フレームつきの操作）ので、部品に「差分送り」を足してから入れる（下の「部品に足すもの」）。

## オンラインの形

```
端末 A ─┐   progress { log }（2秒ごと、変わったときだけ）            サーバー（netplay-kit の部屋の処理）
端末 B ─┼─→ finish { log }（終わった・時間切れ）           ──→  adapter.replay(seed, settings, log) で再生
CPU    ─┘   （CPU は始めに予定を決めるので送らない）                 → measure を覚え、全員にビュー（全員の結果）を配る
                                                                    → 全員確定か、制限時間＋5秒で終わり、順位
```

- **配るもの**：`deal: { seed, settings }`・開始と終わりの時刻・全員の結果（`measure`）と確定の時刻。記録そのもの・CPU の先の予定は配らない
- **検証**：前に受け付けた記録の続きだけを受ける（書き直しの待ったはできない）。再生で投げる記録（ルールに合わない手）・長すぎる記録・知らない操作は断る（`ctx.reject`。部屋は変わらない）
- **時間**：開始の 3.5 秒前に配る（カウントダウン）。制限時間はロビーで選ぶ。Lambda はタイマーを持たないので、`deadline` で、届いたメッセージ（`ping` を含む）のたびに確かめる
- **CPU**：ロビーで足せる（やさしい・ふつう・つよい）。始めるときに、ゲームの CPU の1手（`adapter.cpu.step`）を、強さごとの1手の時間（`adapter.cpu.msPerStep`）で並べ、時刻ごとの結果を決めておく。ビューは、そのときの結果を出す
- **抜けた人**：その時点の結果で確定する（CPU は続きを打たない。端末の記録を引き継げないため）。切断は戻ってくるかもしれないので待つ。30秒たって「CPU に替える」を選ぶと、抜けたのと同じに確定する
- **再接続・再読み込み**：端末は記録を `<ゲーム>.race` に保存し、同じ対戦（開始の時刻とシードが同じ）なら、そこから続ける
- **再戦**：NetplayLobby の「もう一度」（ホストが開始）。前の対戦の保存は、開始の時刻が変わるので使われない

### 既存の仕組みとの関係（矛盾しないこと）

| 仕組み | 扱い |
|---|---|
| 部屋・ロビー（NetplayLobby） | そのまま使う。ロビーの設定は、ゲームの設定（難しさ・時間）と CPU の強さ |
| CPU を足す（`allowCpu`） | そのまま。CPU は予定で動く |
| CPU に替える（`takeoverSeat`）・`onPlayerGone` | `reason: 'left'` で、その時点の結果で確定 |
| 再開（token で同じ席） | そのまま。ビューで今の結果と受け付けた記録の長さ（`accepted`）が届く |
| user-stats（`result` の契約） | `result` が席ごとの `ranks` を返す。同点は同じ順位（引き分けになる）。CPU の席は数えない |
| 128KB（`message-size.js`） | ビューは小さい（全員の結果だけ。数百バイト）。端末から届くのは記録で、上限は `maxLogChars`（既定 16000 字）＋余り。API Gateway の1フレーム 32KB に収める |
| ビューにシードを入れない（`testOnline` の検査） | **このゲームではシードを配るのが仕組み**なので、定義に `notRandomKeys: ['deal.seed']` を書いて、その場所だけ検査から外す |
| 束ねたサーバー（`server/`） | 何も足さない。`games/<名前>/server/src/game-definition.js` を置けば、`import()` で読まれ、束ねで chunk になる（game-2048 で確かめた） |

### 不正

- シードを端末に配るので、端末を調べれば、伏せた札・山札の並び・先の出現が分かる。**不正は防がない**（個人のサイトで、記録の勝ち負けに賞品はない）
- 記録の再生で防げるのは「ルールに合わない手」と「申告の点のごまかし」まで。「先を知ったうえでの正しい手」と「プログラムに打たせる」は防げない
- とくに影響が大きいのは **minesweeper（地雷の場所）** と **video-poker（引き換えの札）**。この2本は、入れる前に決める（「判断が要る点」）

## 部品の構成（solo-race-kit 0.1.0）

| ファイル | 中身 |
|---|---|
| `src/solo-race.js` | ロジック（作る・CPU の予定・記録の確かめ・確定・終わり・順位・ビュー）。adapter の形は先頭のコメント |
| `src/solo-race-definition.js` | `createSoloRaceDefinition({ GameError, adapter })`：netplay-kit の定義を返す |
| `src/solo-race-screen.js` | `SoloRaceSession`（端末の進め方：配られたシードでゲームを作る・記録を2秒ごとに送る・時間切れで確定・保存と再開）・`RaceHud`（残り時間と全員の結果の帯）・`showRaceResult`（順位の窓） |
| `testing.js` | `testSoloRace({ definition, adapter })` |
| `scripts/sync.mjs` | `src/` をゲームの `public/js/solo-race/` に写す（`scripts/create-sync.mjs`） |

ゲームが書くのは、adapter（`public/js/race-adapter.js`。60行ほど）・`server/src/game-definition.js`（数行）・画面のつなぎ（`public/js/online.js`。60行ほど）と、画面の小さな直し（配られた盤を出す口・操作の前後・ヒントと待ったを隠す）・テスト2つ。

## 試作：game-2048

- 型 B。ロビーで難しさ（やさしい 5×5・ふつう 4×4・むずかしい 3×3）・時間（3・5・10分）・CPU の強さを選ぶ。全員が同じ盤・同じタイルの出かたで遊び、制限時間のあいだの得点で並ぶ。動かせなくなったら、その得点で確定
- 記録は `'URDL…'`。オンラインでは1手戻すを使わないので、Z を含む記録と、動かせない向きの手を含む記録は断る
- CPU は、ヒントと同じ評価で1手先を読む（やさしいは半分でたらめ）。1手の時間は やさしい 1.0秒・ふつう 0.65秒・つよい 0.42秒
- 画面：タイトルに「オンラインで遊ぶ」、ゲーム画面の上に残り時間と全員の得点の帯、終わったら順位の窓（もう一度・ホーム）。ヒント・1手戻す・新しいゲームは隠す。ベストの記録と続きからの保存には数えない
- 確かめたこと
  - `npm test -w games/game-2048`：testOnline（共通の検査）と testSoloRace（同じシード・記録の再生・断る記録・確定と順位・時間切れ・CPU・退出）と、定義の単体のテスト
  - `node scripts/online-e2e.mjs game-2048 --finish`：2人の画面で、ロビー・招待URL・開始・終わりまで・記録（A 勝ち・B 負け）・再読み込みで同じ席・退出
  - 本物の画面の操作（盤を動かす）で、2人＋CPU：同じ盤が配られる・カウントダウン中は動かない・相手の帯に2秒ごとに得点が出る・終わると両方に順位の窓・サーバーの得点（記録の再生）が各画面の得点と同じ

## 残りの進め方と見積もり

部品は 0.1.0 で、A・B の型はこのまま入る。1本ごとの作業（adapter・定義・画面のつなぎ・テスト・確かめ）は、型の最初の1本が 3時間ほど、2本目からは手本を写して 1.5〜2時間ほど（担当1人あたり）。

| 順 | ゲーム | 型 | 見積もり | 先にすること |
|---|---|---|---|---|
| 1 | klondike | A | 3時間 | トランプの型の手本にする（伏せ札・3枚めくりの設定・組札の枚数を進みに） |
| 2 | freecell・spider・forty-thieves・pyramid・tripeaks | A/B | 1本 1.5〜2時間 | freecell はシードから問題の番号を作る（`seed % 1000000 + 1`） |
| 3 | calculation・accordion・monte-carlo・couple・golf-solitaire | A/B | 1本 1.5時間 | golf は「少ないほどよい」の順位を部品に足す（下） |
| 4 | mahjong-solitaire・shisen-sho・jigsaw | A | 1本 2時間 | jigsaw は「はまったか」の判定が画面にある（`nearSlot`）。記録の `place` だけを再生する |
| 5 | match-three・wagashi-match | B | 1本 2時間 | 手数のモードで競う（時間のモードは端末の時刻が記録に入るので使わない） |
| 6 | minesweeper・video-poker | A/B | 1本 2時間 | 「判断が要る点」の1を決めてから |
| 7 | falling-blocks・snake・brick-breaker・pinball | C | 部品 3時間＋1本 3時間 | 部品に差分送りを足す。再生の時間を測る（pinball は物理の刻みが細かいので、制限時間を短く） |

合計：担当1人で 45〜50 時間ほど。ゲームどうしは別のフォルダなので、部品を固めてから（2のあと）、型ごとに3〜4人で並べれば 2日ほど。

### 部品に足すもの

| 足すもの | 要るゲーム | 見積もり |
|---|---|---|
| `order: 'low'`（少ないほどよい） | golf-solitaire | 0.5時間 |
| 記録の差分送り（`progress { from, add }`。受け付けた長さからの続きだけ） | アクションの4本（記録が 16000 字を超える） | 2時間 |
| 申告の型（`replay` を持たない adapter は、端末の `measure` をそのまま使い、ビューに印を付ける） | 再生が重すぎると分かったときだけ | 1時間 |
| 観戦（`spectatorView`。全員の結果だけ） | 全部（なくてもよい） | 1時間 |

## 判断が要る点

1. **伏せた情報が見えること**：minesweeper（地雷）と video-poker（引き換えの札）は、端末を調べれば勝てる。(a) 割り切って入れる、(b) この2本は「サーバーが進める型」（操作のたびにサーバーで1手ずつ進め、開けたマス・引いた札だけを返す。遅れと Lambda の呼び出しが増える。部品に1日ほど）、(c) オンラインにしない、から選ぶ。ほかのゲーム（伏せ札・山札・先の出現）は割り切ってよいか
2. **配備**：`game-definition.js` を置いたゲームは、次の配備で束ねたサーバーに自動で入り、入口のページにも「オンライン」と出る（`hasOnlinePlay`）。game-2048 をコミットすると、そのまま公開される
3. **制限時間と競い方**：A の制限時間（10分ほど）、B の手数・ハンド数（video-poker は 10 ハンド、match-three は手数のモード）でよいか
4. **リポジトリの登録**：部品をワークスペースとして使うには、直下で `npm install`（package-lock.json に1行足る）。いまは試作のテストが相対パスで `packages/solo-race-kit/testing.js` を読んでいる。`scripts/check-games.mjs` の `COPIED_PARTS` に solo-race-kit の1行を足すと、写しの検査に入る（今回の担当の範囲の外なので、足していない）
5. **docs/online.md の「3つの型」**：④として「同じ配牌で競う（solo-race-kit）」を足すか
