# ひとり用のゲームのオンライン（同じ配牌で競う）

ひとり用のゲーム（ソリティア・タイル・得点・アクション）を、同じ配牌・盤面で競うオンライン対戦にする仕組み。対応しているのは54本（pokemon-ierukana は共有図鑑の独自のサーバーを持ち、答えの扱いが違うので対象外）。共通部品は `packages/solo-race-kit`（仕様は [その README](../packages/solo-race-kit/README.md)）。部屋の仕組みの全体は [online.md](online.md)。

全員に**同じシード**を配り、各人が自分の端末で遊び、**記録（操作の列）をサーバーが game.js で再生して**結果を決め、順位を付ける。部屋は netplay-kit の「早解き」の型で、部屋・ロビー・CPU を足す・再接続・再戦・記録は netplay-kit のまま使う。

## 型（3つ）

| 型 | 競うもの | 順位（`adapter.order`） | ゲーム（本数） |
|---|---|---|---|
| A 上がりの早さ | 同じ配牌を、制限時間（10分ほど）の中で上がる | `'clear'`：上がった人を早い順、上がれなかった人は進み（組札の枚数・取った枚数・開けたマス）の多い順 | klondike・freecell・spider・forty-thieves・calculation・accordion・pyramid・monte-carlo・couple・mahjong-solitaire・shisen-sho・minesweeper・jigsaw・number-pairs・spot-the-difference・word-cross・color-cube（17） |
| B 同じ盤の点数 | 制限時間か、決まった手数・ハンド数での点 | `'score'`：点の高い順（ゴルフは残り枚数が少ない順） | game-2048・tripeaks・golf-solitaire・video-poker・match-three・wagashi-match・block-fill・bubble-shot・shadow-match・deep-stairs・animal-stack・draw-slope・hoop-shot・pin-shot・spring-shot・word-trail（16） |
| C アクションの点数 | 同じシード（同じ配置・同じ出現）で、1回のプレイの点 | `'score'` | brick-breaker・falling-blocks・snake・pinball・chain-drop・fruit-merge・star-lane・tower-road・rock-blaster・acorn-maze・hedgehog-road・busy-diner・whack-mole・march-guard・light-order・line-claim・moon-landing・paper-plane・rail-switch・tilt-maze・top-racer（21。light-order は覚えた長さで、記録は押した順だけ） |

A と B はどれも同じ部品で、違いは adapter の `order`・`measure`・制限時間だけ。C は記録が長くなる（フレームつきの操作）ので、差分送りを使う（下の「作りで気をつけること」）。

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
- **再接続・再読み込み**：端末は記録を `<ゲーム>.race` に保存し、同じ対戦（開始の時刻とシードが同じ）なら、そこから続ける。すでに終わった局面で、確定がまだ届いていなければ、開いたときに送る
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
| 束ねたサーバー（`server/`） | 何も足さない。`games/<名前>/server/src/game-definition.js` を置けば、`import()` で読まれ、束ねで chunk になる |

## 伏せ情報と不正（ユーザーの決定）

- **伏せ情報は端末に渡る（不正はできるが、そのまま遊べる）**。シードを端末に配るので、端末を調べれば、伏せた札・山札の並び・地雷の位置・先の出現が分かる。ビデオポーカーやマインスイーパーも、サーバーが進める型にはせず、割り切ってオンラインにする（個人のサイトで、記録の勝ち負けに賞品はない）
- 記録の再生で防げるのは「ルールに合わない手」と「申告の点のごまかし」まで。「先を知ったうえでの正しい手」と「プログラムに打たせる」は防げない

## 部品の構成

| ファイル | 中身 |
|---|---|
| `src/solo-race.js` | ロジック（作る・CPU の予定・記録の確かめ・確定・終わり・順位・ビュー）。adapter の形は先頭のコメント |
| `src/solo-race-definition.js` | `createSoloRaceDefinition({ GameError, adapter })`：netplay-kit の定義を返す |
| `src/solo-race-screen.js` | `SoloRaceSession`（端末の進め方：配られたシードでゲームを作る・記録を2秒ごとに送る・時間切れで確定・保存と再開）・`RaceHud`（残り時間と全員の結果の帯）・`showRaceResult`（順位の窓） |
| `testing.js` | `testSoloRace({ definition, adapter })` |
| `scripts/sync.mjs` | `src/` をゲームの `public/js/solo-race/` に写す（`scripts/create-sync.mjs`） |

ゲームが書くのは、adapter（`public/js/race-adapter.js`。60行ほど）・`server/src/game-definition.js`（数行）・画面のつなぎ（`public/js/online.js`。60行ほど）と、画面の小さな直し（配られた盤を出す口・操作の前後・ヒントと待ったを隠す）・テスト2つ。

## ゲームごとの決まりの例

### game-2048（型 B）

- ロビーで難しさ（やさしい 5×5・ふつう 4×4・むずかしい 3×3）・時間（3・5・10分）・CPU の強さを選ぶ。全員が同じ盤・同じタイルの出かたで遊び、制限時間のあいだの得点で並ぶ。動かせなくなったら、その得点で確定
- 記録は `'URDL…'`。オンラインでは1手戻すを使わないので、Z を含む記録と、動かせない向きの手を含む記録は断る
- CPU は、ヒントと同じ評価で1手先を読む（やさしいは半分でたらめ）。1手の時間は やさしい 1.0秒・ふつう 0.65秒・つよい 0.42秒
- 画面：タイトルに「オンラインで遊ぶ」、ゲーム画面の上に残り時間と全員の得点の帯、終わったら順位の窓（もう一度・ホーム）。ヒント・1手戻す・新しいゲームは隠す。ベストの記録と続きからの保存には数えない

### klondike（型 A。トランプのソリティアの手本）

ロビーで、めくる枚数（1・3）・時間（5・10・15分。既定 10分）・CPU の強さを選ぶ。人間 2〜4人（CPU も可）。最小人間数は既定の 2（`minHumans: 1` は宣言しない）なので、CPU だけを足しても始められない。
- 配牌はサーバーが決めたシードそのまま（「解ける配置だけ」は使わない。解けない配置が混ざることがある）。ヒント・元に戻す・やり直し・新しいゲーム・今日の問題は使わない
- 順位：上がった人を確定の早い順に、上がれなかった人は組札の枚数（`score`。上がりは 52）の多い順。結果の文は、上がりなら「上がり（N手）」、途中なら「N/52枚」
- 記録は短い文字の配列（山札をめくる `d`、札を動かす `<元><先>[枚数]`。`wt3`・`t1t43`・`t2f1`）。1000手で 6000 字ほどなので、上限 16000 字に収まる
- CPU は、ソルバーが最初に調べる手（`firstChoice`）。ソルバーで先を読むのは、始めるときに時刻ごとの進みを一度に決めるサーバーで重すぎるので避けた。やさしい・ふつうは、一定の確率でできる手からでたらめに選ぶ。進み（組札の枚数と表になった札の数の最高値）がないまま続いたら止める
- **伏せ情報は端末に渡る（不正はできるが、そのまま遊べる）**

### minesweeper（型 A）

- 最初に開けるマスをシードから決めて開けた状態で始め（今日の問題と同じ。最初に開けるマスで地雷の置き方が変わると、全員が同じ盤にならない）、記録は文字列（`o<マス>;`・`m<マス>.<印>;`・`c<マス>;`）。地雷の置き方を選ぶ `layout`・ヒント・元に戻すは使わない。オンラインは人間同士（`minHumans` は既定の2。CPU は人数合わせ）

### chain-drop・fruit-merge・star-lane・tower-road・rock-blaster（型 C）・deep-stairs（型 B）

- 時間で進む5本は、記録を「前の操作からの刻み数（36進）＋操作の文字」の文字列にする（各ゲームの `race-log.js`。先頭は `0S`）。差分送り
- chain-drop は「ひとりで」の形だけ（対戦と連鎖の問題は使わない）。始まりの3秒の数えは飛ばす
- star-lane のオンラインは、指の動きを整数の px にして記録する（1刻み 25 まで。端数は次の刻みへ回す）。長さの上限は 48000 字（rock-blaster も同じ）
- tower-road の得点は、守りきった波の数×1000＋残り体力×10。刻みは波の間だけ進み、準備の長さは順位の同点（早いほうが上）にだけ効く
- deep-stairs は手番制で、操作の文字列をまるごと送る。得点は、下りた階×100＋経験値の合計（宝を取ると 1000＋（1000−手数）を足す）
- rock-blaster は画面の土台（shell.js。shell-kit の写し）を直さず、ui.js の上書きでオンラインに対応する

## トランプのソリティアを足す手順（klondike を手本に）

freecell・spider・forty-thieves・golf-solitaire・tripeaks・pyramid・monte-carlo・accordion・calculation など。手本は `games/klondike`（そこから写して書き換える）。型 A（上がりの早さ）は klondike のまま、型 B（tripeaks・golf-solitaire など、点・残り枚数で競う）は `order` と `measure` を変える。

### 作るファイル（klondike と同じ名前・同じ場所）

| ファイル | 中身 |
|---|---|
| `public/js/race-adapter.js` | adapter（60〜120行）。下の「adapter に書くこと」 |
| `server/src/game-definition.js` | klondike のものをそのまま写す（`createSoloRaceDefinition({ GameError, adapter })`。コメントのゲーム名だけ直す） |
| `public/js/online-config.js` | `GAME` をフォルダ名にする |
| `public/js/online.js` | klondike のものを写し、`storageKey: '<ゲーム>.race'`・`title`・`game` を直す |
| `public/js/solo-race/`・`solo-race-kit.lock.json` | `node packages/solo-race-kit/scripts/sync.mjs <ゲーム>`（netplay-kit の画面側の写しが先に要る） |
| `test/online.test.js`・`test/game-definition.test.js` | 下の「テスト」 |

### game.js から出すもの

adapter が使うので、game.js（か、それが使う module）から次を export する。どれも standards の必須の「記録と再現」で、すでにあるはず。

- `createGame({ seed, <設定> })`：シードから同じ配牌を作る（乱数は `random.js` のシード付きだけ。`Math.random`・時刻を使わない）。freecell は `createGame({ number })`（`number = seed % 1000000 + 1`）
- `applyCommand(game, command)`：`{ ok, error }` を返す（書き換えて、ルール違反は `ok: false`）。上がったら `game.won`（か同じ意味の印）
- 局面の数（組札の枚数・取った枚数など）を、game から読める形で持つ（measure の `score` にする）
- ヒント用のソルバーがあれば、その「最初に調べる手」を CPU に使える（klondike の `firstChoice`）。なければ、legal な手（`legalCommands`）から選ぶ

### adapter に書くこと（klondike の race-adapter.js が見本）

- `order`：`'clear'`（上がった人が先。ほかは `score` の多い順）か `'score'`
- `settings.defaults()`・`validate(next)`：ロビーの設定（めくる枚数・難しさなどと `minutes`）。知らない値は Error。`cpuLevel` は部品が持つので書かない
- `create({ seed, settings })`・`timeLimitMs(settings)`
- `logOf(game)`・`replay({ seed, settings, log })`：**記録を短い文字の配列にする**（klondike は `'d'`・`'wt3'`。`{ type, from, to }` のままだと 1手 40字ほどになり、上限 16000 字に届く）。`replay` は、形が違う記録・ルール違反の手・上がったあとの手で**投げる**（`applyCommand` の `ok: false` を投げに変える）。末尾に余りの文字がある記録（`'dd'` など）も投げる
- `measure(game)`：`{ score, done, cleared, moves }`（数と真偽値だけ）。`done` は「もう打てない・上がった」。上がるまで続けたいときは `done: game.won`
- `cpu.step(game, { level, random })`：1手打つ。打てなければ `false`。**無限に続けない**こと（山札を何周もする・同じ手の行き来は、進みの最高値が伸びないまま続いたら止める）。`cpu.msPerStep(level)`：1手の時間（klondike は 2.2・1.4・0.9 秒）
- `formatMeasure(measure)`：帯と結果の窓に出す短い文（`export` して online.js が使う）。`raceSettingsOptions`：ロビーの設定の選択肢（`export`）

### 画面（ui.js）の直し

klondike の ui.js の差分（`beginOnline`・`endOnline`・`isOnline`）を写す。

- `beginOnline(game, race)`：配られた game（再読み込みなら手が進んだ局面）を出す。`session` に `online: true` を入れ、保存・成績・ベストには数えない（`persist` は `session.online` で何もしない）
- `endOnline()`：部屋を出たら、盤を隠してタイトルに戻る
- 手を打つ関数（klondike の `play`）の先頭で `this.race?.canPlay()` を確かめ、打ったあとに `this.race?.changed()`。上がったときは、成績の記録と結果の窓（ローカルの）を出さず、「ほかの人を待っています」の知らせだけ。結果の窓は、対戦の終わりに online.js の `showRaceResult` が出す
- ヒント・元に戻す・やり直し・新しいゲーム・今日の問題（あれば）・続きからの保存は、オンラインでは使えなくする（ボタンを `hidden`、関数の先頭で `isOnline` なら戻る）
- ホーム（戻る）は `this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()`（online.js が `ui.onlineLeave = () => lobby.confirmLeave()` を決める）
- index.html に、タイトルの `<button id="online" hidden>` と、ゲーム画面の盤の上に `<div id="race-hud" class="race-hud"></div>`。style.css に `.race-hud` の2行（klondike 参照）。遊び方に「オンライン」の項。main.js で `ui.online = setupOnline(ui)`

### 仕上げ

- `npm run sw -w games/<ゲーム>`（`public/sw.js` の PRECACHE を作り直す）
- `package.json`：`portal.players` を `[1, 2, 3, 4]` に、`standards.skip` の `game-definition`・`online` を消す（`cpu` の理由は、オンラインの CPU があることに直す）
- README：「オンライン対戦」の節（型・設定・記録の形・CPU・**伏せ情報は端末に渡る（不正はできるが、そのまま遊べる）**）

### テスト

- `test/online.test.js`（人間2人。`testSoloRace` は人間2人＋CPU）：`testOnline({ definition })` と `testSoloRace({ definition, adapter })` の2行。klondike のものを写す
- `test/game-definition.test.js`：
  - 設定（`definition.settings.defaults()`・`validate`。知らない値は `GameError`）、`definition.minHumans` が未定義（既定の 2）
  - 記録の文字の往復（あれば `encode`・`decode`）と、おかしな文字の拒否
  - 同じシードで同じ配牌、設定（めくる枚数など）で再生が変わること
  - 再生が投げる記録：動かせない手・知らない文字・上がったあとの手・配列でない記録
  - `measure`：上がり（`cleared`）と途中の `score`、`formatMeasure`
  - 順位：`createSoloRace`（`random` を `() => seed / 2 ** 32` にして、解ける配置のシードを部屋のシードにする）→ `checkSoloRaceCommand`・`applySoloRaceCommand` で3人の記録を渡し、`standings` が「上がった人が先、ほかは枚数順」になること（solo-race.js の関数を直接呼べば、部屋を作らずに書ける）
  - CPU：つよいほど、同じ時間の終わりの進み（`game.players[i].plan.at(-1).measure.score`）が大きい。`cpu.step` が有限の手で `false` を返す
- 全体：`npm test -w games/<ゲーム>`、`node scripts/online-e2e.mjs <ゲーム> --finish`、`node scripts/check-games.mjs`、`node scripts/standards.mjs --check`、`node packages/solo-race-kit/scripts/sync.mjs check --all`、`node scripts/server-inputs.mjs --check`、`node --test scripts/server-bundle.test.mjs`
- 画面：ヘッドレス Chrome で2人（A は `localhost`、B は `127.0.0.1`）。同じ配牌・カウントダウン中は動かせない・手を打つと相手の帯に進みが出る・結果の窓に順位

## 作りで気をつけること

- **差分送り**：adapter に `diffLog: true` を書いたゲームは、サーバーが受け付けた長さ以降の分だけを `{from, add}` で送る（長いときは12000字ずつ）。サーバーは先を飛ばした差分と書き直しを断り、重なった分は受け流す。記録の区切りは `logBoundary` で操作の境目に合わせる。20本が使う
- **部屋は DynamoDB の1項目（250KB 上限）**：人数×記録の上限を、これ以下に収める。アクション系の記録は「フレームまたは刻み数＋操作の1文字」の文字列で、3分の記録が 16000〜48000 字（brick-breaker が最大）
- **再生は決定的でなければならない**：pinball の物理は `Math.sin/cos/hypot` を使うと、エンジンによる末尾1ビットの違いで得点が大きくずれた（7470 と 3010）。足し引き・掛け算・割り算・平方根だけの `exact-math.js` に置き換え、Node（V8）と JavaScriptCore で同じ値になることをテストで固定した。三角関数・`hypot`・`pow` を使うゲームを足すときは同じ注意が要る（star-lane・rock-blaster も `exact-math.js` を持ち、逆正接もそこで作る）
- pinball は、3分の記録の再生に約110ms かかる（受け取るたびに最初から）ので、選べる時間は3分まで
- golf-solitaire は1ホールだけ（9ホールのラウンドは使わない）。tripeaks の CPU は、上がりを目指す手を打つだけで、得点を伸ばす読みはしない
- 共通テスト（`testSoloRace`）は、`diffLog` のゲームには差分の検査も自動で試す。CPU の20手のうちに確定するゲームでも落ちない
- CPU の手順は、部屋に CPU が複数いると、同じ配牌でソルバーが何度も走る（forty-thieves はテストに約11秒）。シードごとに手順を覚えておく仕組みは、必要になったら足す
