# puzzle-kit

論理パズルのゲーム（1つのゲームに1種類のパズル）の共通部品（0.3.0 から今日のパズル・タイムアタックを、0.4.0 からステージを画面から外し、オフラインの遊び方はフリーだけ。そのコード（`daily.js`・`stats.js`・`stages.js` など）と保存データは、読めるように残してある）。画面（タイトル・遊ぶ画面・結果・遊び方・記録・オンライン）、1人用の遊び（フリー）、オンラインの早解きレースの定義、CPU、テストの道具をまとめている。

ゲームはビルドしないので、画面の部品は各ゲームにコピーして使う（packages/sound・netplay-kit と同じ「コピーして同期」）。ゲームは、パズルの種類1つ（`js/puzzles/<id>/`）と、名前・色・曲などの小さなファイルだけを持つ。

最初のゲームは `games/nonogram`（お絵かきロジック）。新しいゲームは、これを型にして作る（下の「種類をゲームにする」）。

## 構成

| 場所 | 中身 |
|---|---|
| `client/js/main.js` | 画面（タイトル・遊ぶ画面・結果・遊び方・記録・オンライン）。`window.__app` で確かめられる |
| `client/js/session.js` | 1人用の遊びのロジック（`applyCommand`・`replay`・時間とヒントの加算） |
| `client/js/puzzle-set.js` | 問題の組（シードから難しさと問題のシードを決める）と、今日のパズル（日本時間の日付で決まる3問。画面には出さない） |
| `client/js/daily.js` | 今日のパズル（画面には出さない）の日付（JST）・その日の状態（まだ・解きかけ・解いた。保存は `<頭>.daily`）・共有の文。1日1回で、始めたら続きから、解いたら結果を見るだけ |
| `client/js/race.js` | オンラインの早解きのロジック |
| `client/js/race.js`（協力） | オンラインの協力（同じ盤を全員で埋める）のロジックも同じファイル（`createCoop`・`applyCoopItems`・`coopView`） |
| `client/js/race-definition.js` | オンライン対戦の定義（netplay-kit）を作る `createRaceDefinition({ GameError })` |
| `client/js/cpu-player.js` | CPU（解き終わる時間）とヒント（`suggest`） |
| `client/js/result-hook.js` | 遊びが終わったときの知らせの入口 `onGameResult(info)`（1問・組・レースが終わるたびに1回）。サイト全体の利用者ごとの記録は、ここだけでつなぐ |
| `client/js/records.js` | 種類の追加の記録欄（`records`：手数・押した数など）の最少を、端末に覚える・比べる（DOM に触れない） |
| `client/js/stages.js` | 種類のステージ（`stages`：面を選ぶ・順に進む）の一覧・クリア済み・次の面（DOM に触れない） |
| `client/js/stats.js` | 端末の記録（フリーの最短・オンラインの回数。タイムアタック・今日のパズルの記録は、保存だけ残して画面には出さない） |
| `client/js/storage.js`・`music.js`・`help.js`・`random.js` | 保存・音・遊び方の中身・シード付きの乱数 |
| `client/js/help-pictures.js` | 遊び方の図。種類の `examples`（ルールの例の小さな盤面）を、ルールの段落のあとに種類の `render`（読むだけ）で描く。○・✕ の印は文字で、まちがいの印と完成の色は種類の `check` から付ける |
| `client/js/puzzles/registry.js` | ゲームの種類（`js/game.js` の `type`）を引く。**種類の形の決まりは、このファイルの先頭のコメント** |
| `client/js/puzzles/common/dom.js` | 種類の画面で使う道具（`injectStyle`・`el`・`svg`・`observeSize`・`cellAt`） |
| `client/css/style.css` | 共通の見た目。色は変数で、ゲームの `css/theme.css` が上書きする。種類の画面の道具のボタンは `class="tool"` と `aria-pressed` |
| `scripts/sync.mjs` | 同期（下） |
| `testing.js` | テストの道具（下） |
| `tools/precache.mjs` | sw.js の先読みの一覧を作り直す（ゲームの `npm run sw`）。本体は `packages/pwa/tools/precache.mjs`（pwa の README）で、ここは呼ぶだけ |
| `tools/cpu-match.mjs` | CPU の確かめ（ゲームの `npm run cpu-match`） |
| `tools/icons.mjs` | 絵の SVG 1つから、アイコン一式を作る |

`client/` の下は、同じ並びでゲームの `public/` にコピーされる（`client/js/main.js` → `public/js/main.js`）。

ゲームが持つファイル（コピーしない・同期で確かめない）：

| ファイル | 中身 |
|---|---|
| `public/js/game.js` | `id`（フォルダ名）・`title`・`type`（種類）・`bgm`（曲の名前）と、`STORAGE_PREFIX`（保存の名前の頭） |
| `public/js/puzzles/<id>/` | 種類（`index.js`・`logic.js`・`render.js`） |
| `public/js/online-config.js` | オンラインの接続先（`GAME` と `getServerUrl`。配備先の URL はリポジトリ直下の `online-url.js`） |
| `public/js/sound/bgm.js` | ゲームの曲 |
| `public/css/theme.css` | ゲームの色 |
| `public/index.html`・`manifest.webmanifest`・`sw.js`・アイコン | ページと PWA |
| `server/src/game-definition.js` | サーバーの定義（`createRaceDefinition` を呼ぶだけ。`handler.js` は書かない） |

## 遊ぶ画面

- 盤の上は、高さを固定した1行（短い操作の説明。解けたら「正解！」）。盤は、ヒントを出しても手を打っても動かない
- 盤の下の1行に、最初から・待った・やり直し・ここから試す（目印）・ヒント。`main.js` が、`index.html` の `#reset`・`#undo`・`#hint` を移して組む
- ヒントの理由とエラーは、盤に重ねるカード（`.tip`）に出す。光るマス（`.recommended`）を隠すときと、光るマスが分からない描き方では、上側に出す（上でも光るマスに重なるなら、重なりの少ない方）。手を入れるとカードは閉じるが、光は示した手が盤に入りきるまで残り、その間に電球を押し直しても回数は増えない。示した手と食い違う手・待った・やり直し・最初から・目印まで戻す・次の問題で消える。下に出すと光るマスか盤の中のボタンに重なるときは、上側に出す。線を引く種類は、示した線の先頭から（逆の端からでも）途中まで引いた状態でも光を残す。2回押しで入れる手（`session.js` の `TAP_CYCLE_TYPES` の種類）は、1回目の値でも光を残し、ほかの所に手を入れたら消す。理由を示せないヒント（`answerOnly`）は、そのことを文に足す
- 解きかけがあるときの「新しい問題」は、2回押すと始める（指やマウスの続けざまの2回目は、少し待たせる）
- オンラインの対戦が終わったら、盤の下の「最初から」は「結果」になり、閉じた結果の窓を開き直せる（そこから再戦に進む）
- 目印（`mark`・`rewind`・`unmark`）とやり直し（`redo`）は、`session.js` の `editBoard` で、1人用の記録にもオンラインの端末の中にも同じように働く（サーバーには送らない）

## 種類が足せる口（なくてもよい。使わないゲームは何も変わらない）

種類（`js/puzzles/<id>/index.js`）に次を足すと、puzzle-kit の画面が使う。形は `client/js/puzzles/registry.js` の先頭のコメント。

- **短い操作の説明 `controlsShort`**：盤の上の1行に出す（全角22字ほどまで）。全文の `controls` は遊び方に出る
- **手数を競う種類 `retry: true`**：結果に「同じ問題をもう一度」を出す。解き直しは、解いた数には入るが、最短と手数の記録には入れない。ヒントを使って解いた面も、最短と手数などの最少には入れない
- **解き直しも記録に数える `retryRecords: true`**：問題が条件（枚数など）で1つに決まる種類は、解き直しも手数の記録に数える（最短には数えない）
- **問題の指定 `pickSeed(difficulty)`**：タイトルで選んだ条件の問題のシードを返す（null ならランダム）。解きかけの確かめは、ふだんの「新しい問題」と同じ
- **どの面か `problemKey(seed, difficulty)`**：決まった面から選ぶ種類が、シードで出る面の番号を返す。`planSet` が、組の中と直前の組で同じ面を避ける
- **遊び方の最後の一文 `answerNote`**：解き方が何通りもある種類は、「答えは1つに決まります」を差し替える。ヒントで光るものの名前は `hintTarget`
- **追加の記録欄 `records`**：手数・押した数・最少記録のような、時間のほかの記録。`{ storageKey, key(puzzle), metrics: [{ id, label }], measure(puzzle, state) }`。
  - 解いたとき（1人用もオンラインも）、`measure` の値（小さいほど良い整数）を端末の `<頭>.<storageKey>` に、`key` ごとの最少で覚える。結果の窓に、値と「初めての記録」「自己ベストを更新」「自己ベスト N」を出す（問題が1つなら窓の上、組なら1問ごとの行）
  - 覚えている最少は、タイトルの「記録」の「自己ベスト」にも出す（ステージのある種類は面ごと、ない種類は難しさごと。記録がなければ欄ごと出さない）
  - 保存の形は `{ <key>: 値 }`（`metrics` が1つなら数、2つ以上なら `metrics` と同じ順の配列）。倉庫番の `sokoban.best`（`[手数, 押した数]`）・スライドパズルの `sliding-puzzle.bestMoves`（`{ 大きさ: 手数 }`）は、この形のまま読める。形のおかしい項目は捨てる
  - 盤の画面（`render`）は、記録を覚えない。盤の下に今の手数を出すのは、盤の画面のままでよい
- **ステージ `stages`**（0.4.0 から画面には出ない。`main.js` の `STAGES` を null にしてある。定義と、以下の仕組みのコードは残してある）：
  - 以下は、画面を出していたころの仕様：`[{ difficulty, seed, label? }]`（並べた順が進む順。難しさごとにまとめる）。1面は `generate(seed, difficulty)` の問題なので、`generate` は同じシードなら同じ面を返す。
  - タイトルに「ステージ」のタブ（先頭。`stages` があるゲームは初めてのとき、これを選ぶ）が増える。難しさの欄で難しさを選ぶと、その難しさの面の一覧（番号のボタン。クリア済みは ✓、次の面は太い枠と「次」）が出て、どの面も選んで遊べる（順に解かなくてもよい）。「はじめる」は、その難しさのまだの最初の面（全部済みなら最初の面）。結果の窓の「次のステージ」は、同じ難しさの次の面（最後の面は「もう一度」）
  - ステージの遊びは、時間を計らない（ヒントの加算もない）。解いた面は `<頭>.stages`（`{ cleared: { '<難しさ>:<シード>': 1 } }`）に覚える。面の並びを変えても、(難しさ, シード) が同じなら記録は残る
  - 既存の遊び（フリー・オンライン）との関係：どれも変わらない。フリーは、これまでどおり難しさごとのランダムな1問（`stages` のある種類では、ランダムな面）
  - タブと一覧は main.js が作るので、`index.html` は直さない
- **`solve` の `count`**：解が何通りもある種類（倉庫番・スライドパズル・ペグソリテア）は、「解けるか」（1 か 0）を返す。共通のテスト `testPuzzleType` は `count: 1` を求めるので、解が複数ある種類は、この意味で作る

## オンラインの協力（`coop: true` の種類だけ）

部屋の設定に「遊び方：早解き／協力」が出る（既定は早解き。`play` のない昔の部屋と、`mode` のない対戦は早解き）。`coop` のない種類は、画面も部屋の設定も今までと同じ。

- 付けられるのは、状態が「マスの数の長さの配列」だけで、先頭の配列がマスの値（0 は空き）の種類（数独・お絵かきロジック）。`render` は `options.owners`（マスごとの席番号。なければ -1）を番号の印で描く。色は `style.css` の `.seat-N`（`--seat`）
- 端末は `{ type: 'coop', items: [{ id, index, input | undo | hint }] }` を送る。自分の画面には先に出し、サーバーの盤面にまだ当たっていない入力を重ねて描く。返事（`ack`）を待つ間の分はまとめ、送る間隔は 300ms 以上、返事がなければ 4 秒で送り直す。サーバーは `ack` 以下の番号を当てないので、送り直しや順番の入れ替わりで二重にならない
- 同じマスは後の入力が勝つ。「待った」は自分の直前の入力だけ（そのあとほかの人が書き替えた所は残す）
- 時間の制限と加算はない。順位はなく、`result` は `{ coop: true, won: true }`。端末の記録は対戦の回数だけ
- CPU は使えない（`canStart` で断り、ロビーの CPU の欄を隠して理由を出す）。抜けた席はそのままで、残った人が続ける。観戦できる（`maxSpectators`）

## 同期

```bash
node packages/puzzle-kit/scripts/sync.mjs <ゲーム>            # client/ を public/ にコピーし、puzzle-kit.lock.json を置く
node packages/puzzle-kit/scripts/sync.mjs check <ゲーム>      # 手で直されていないか、今の本体と同じか（違えば終了コード1）
node packages/puzzle-kit/scripts/sync.mjs check --all         # puzzle-kit.lock.json を持つゲームをすべて
```

- 写しは直さない。直すときは `client/` を直して、全ゲームに同期する（`check --all` で確かめる）。同期したら、各ゲームで `npm run sw` を流す
- コピー先が手で直されていたら、同期は止まる（`--force` で上書き）
- 版（package.json の version）は、写しの先頭の1行と lock に入る
- `client/` を変えたら、package.json の version も上げてから同期する（上げないと、写しの先頭の「0.1.1 からコピー」や lock の版から、どの中身の写しか区別できない。`check` は内容全体を比べるので、上げ忘れても検査は正しく動く）

## テストの道具

ゲームの `test/` から呼ぶ（`games/nonogram/test/` が見本）。

| 関数 | 確かめること |
|---|---|
| `testPuzzleType(type)` | 種類の共通の決まり：同じシードなら同じ問題・作る時間（この PC で、やさしい 200ms・ふつう 400ms・むずかしい 800ms）・シードと答えを含まない・解は1つ・何も書いていない状態とでたらめに書いた状態から、ヒントで解ける・入力が状態を書き換えない・おかしな状態と入力で投げない・遊び方の図（`examples`）が 4〜8場面で、○ の例にまちがいがなく ✕ の例はまちがいがあるか解けていない |
| `testReplay({ session, puzzleSet })` | 記録から同じ局面・同じ時間になる。`describe('記録からの再現', …)` の中で呼ぶ |
| `testRace({ definition, type, race, session })` | オンラインの早解き。test-kit の `testOnline({ definition })` と一緒に呼ぶ |
| `testPrecache(gameDir)` | sw.js の PRECACHE が public/ のファイルと合っている |

`testPuzzleType` は、種類に `records`・`stages` があれば、その形（決まりどおりか・解けた状態を `measure` できるか・どの面も同じ問題を作れて、はじめは解けていないか）も確かめる。

## 種類をゲームにする

`games/puzzle-collection/public/js/puzzles/<id>/` の種類を、`games/<id>/` の1本のゲームにする手順。`<id>` は種類の id（`lightup` など）で、ゲームのフォルダ名・保存の名前の頭・オンラインの名前・音のライブラリの名前に、そのまま使う。web-games の直下で作業する。

**守ること**：直してよいのは `games/<id>/` だけ。puzzle-kit（`packages/puzzle-kit`）・ほかのゲーム・`games/puzzle-collection` は直さない。共通の部分に直しが要るときは、puzzle-kit の担当に伝える。画面の文と注釈は日本語。git の状態を変えるコマンド（add・commit・stash など）は使わない。

### 1. 型からコピーする

```bash
G=<id>
mkdir -p games/$G
rsync -a --exclude node_modules --exclude public/js/puzzles/nonogram --exclude test/logic.test.js games/nonogram/ games/$G/
cp -R games/puzzle-collection/public/js/puzzles/$G games/$G/public/js/puzzles/
```

- 種類のフォルダの import（`../../random.js`・`../common/dom.js`）は、そのまま使える。書き換えない
- 種類が途中（`index.js` か `render.js` がない、契約テストが通らない）なら、`client/js/puzzles/registry.js` の先頭のコメントの形で仕上げる。見本は `games/nonogram/public/js/puzzles/nonogram/`。ないもの（ぬりかべ）は、同じ形で作る

### 2. 名前を差し替える（nonogram・お絵かきロジック → このゲーム）

| ファイル | 直すところ |
|---|---|
| `public/js/game.js` | 種類の import、`id`、`title`、`bgm`（曲の名前）、`STORAGE_PREFIX = '<id>.'` |
| `public/js/online-config.js` | `GAME = '<id>'`、注釈の `?game=` |
| `server/src/game-definition.js` | 注釈のゲームの名前 |
| `public/index.html` | `<title>`・`apple-mobile-web-app-title`・`<h1 class="logo">`、タイトルの絵（`#title-art` の SVG。その種類の小さな問題を描く。`var(--accent)` などの変数を使う） |
| `public/manifest.webmanifest` | `name`・`short_name`・`description` |
| `public/sw.js` | `const CACHE = '<id>-v1'`（先読みの一覧は、4 の `npm run sw` で作り直す） |
| `public/css/theme.css` | `--accent`・`--accent-strong`・`--accent-soft`（ほかのパズルのゲームと違う色にする）と注釈 |
| `scripts/cpu-match.mjs` | 注釈の `games/nonogram` |
| `package.json` | `name`、`portal.original`（英語名。例 Light Up）・`portal.aliases`（ひらがなの読みと別名）。`genres: ["パズル"]`・`players: [1, 2, 3, 4]` はそのまま |
| `README.md` | ゲームに合わせて書き直す（`## 遊び方`・`## CPU`・`## オンライン対戦`・`## 開発`・`## 決めたこと`） |
| `test/logic.test.js` | その種類のロジックのテストを書く（生成の大きさ・解き方の要の関数など、数個でよい） |

ほかのテスト（`contract`・`replay`・`online`・`pwa`・`stats`）は、そのまま使える。最後に `grep -rn "nonogram\|お絵かき\|Nonogram" games/$G --exclude-dir=node_modules` で、直し残しがないかを見る（残ってよいものはない）。

### 3. アイコンと曲

- アイコン：その種類の絵を `viewBox="0 0 64 64"` の SVG に描き（背景なし、端から 6 くらいあける）、`node packages/puzzle-kit/tools/icons.mjs $G <絵.svg>` で6つのファイルを作る。小さくしても何のパズルか分かる絵にする。Read で PNG を見る
- 曲：`packages/sound/docs/composing.md` のとおりに1曲書き、`Sound.register('<id>', { songs: { <曲名>: … } })` で登録して、`game.js` の `bgm` に曲名を書く。ほかのパズルのゲームと雰囲気を変える（調・テンポ・楽器）
  - `node packages/sound/tools/lint-songs.mjs games/$G/public/js/sound/bgm.js` で「ぶつかり」「避けたい音」をなくす
  - `node packages/sound/tools/measure.mjs --extra games/$G/public/js/sound/bgm.js --parts --out <作業用のフォルダ>` で、全体を -39 LUFS（±1dB）、パートの差を composing.md の目安に入れる

### 4. 同期する

```bash
node packages/puzzle-kit/scripts/sync.mjs $G
node packages/sound/scripts/sync.mjs $G
node packages/netplay-kit/scripts/sync.mjs games/$G --client-only --allow-dirty
npm run sw -w games/$G
```

### 5. CPU の速さを合わせる

種類の `cpuSecondsPerStep`（ヒント1つ分の手に、ふつうの人がかける秒数）を、`npm run cpu-match -w games/$G` を見て、ふつうの難しさで CPU（ふつう）が 1.5〜3 分になるように決める。ヒントで止まる問題があれば、種類の `hint` を直す。

### 6. 確かめる（すべて終了コード 0）

```bash
npm test -w games/$G
node scripts/standards.mjs --check $G
node packages/puzzle-kit/scripts/sync.mjs check $G
node scripts/layout-check.mjs $G --sizes all
node scripts/online-e2e.mjs $G
npm run cpu-match -w games/$G
```

- 推奨の項目も見る：`node -e "import('./scripts/standards.mjs').then(async m => console.log((await m.evaluateGames('games', ['$G']))[0].results))"` で ✗ がないこと
- 画面を自分の目で見る：`public/` を空いたポート（8080 は使わない。`lsof -nP -iTCP:<port> -sTCP:LISTEN` で確かめる）で配り、タイトル・遊ぶ画面（`?play&difficulty=hard&seed=7`）・結果を、375×548 と 390×664 で撮って Read で見る（web-game-dev の `scripts/screens.mjs`）。むずかしいの盤面が小さすぎないか、数字が重ならないか、ヒントで光るマスが見えるか。立てたサーバーは止める
- 報告：作ったファイル、上の終了コード、cpu-match の結果、画面の画像のパス、直した種類の不具合、決めたこと

## 決めたこと

- 0.12.5：画面を拡大してごく狭くなったとき（幅 340px 以下）も、タイトルの難しさの「むずかしい」が切れないようにした
- 0.12.6：文字を大きくした端末で、タイトルの難しさや種類の切り替えの字が切れないように、折り返すようにした
- 0.12.7：解き直しも追加の記録欄に数える種類（retryRecords）の遊び方が、「記録には数えません」のままだったのを、実際の数え方に直した
- 0.12.8：協力を観戦していた人の端末で、解けたときにオンラインの対戦の回数が増えないようにした
- 0.12.9：オンラインの早解き・協力で、開始前（数えている間）の操作を受け付けないようにした
- 0.12.4：完走の待ち画面の「ほかの人の盤面を見る」が、次の対局の開始前の数えなどに残らないようにした
- 0.12.3：種類に `noUndo: true` を付けると、遊び方に「待った」「やり直し」「ここから試す」の説明を出さない（取り消せない種類で使う。ボタンを隠すのは種類の描画の側）
- 0.12.2：`TAP_CYCLE_TYPES` に binary-grid を足した（ヒントの「1」を入れる途中で、光が消えない）
- 0.12.1：ステージの一覧（今は画面に出ない）の面は、解きかけがあるとき、同じ面を2回押すと始める（4秒で元に戻る）
- 盤の種類（対角線・霧の中など）は、種類の `variants`（`registry.js` の先頭）で足す。どの種類かは問題のシードに持たせるので、続き・解き直し・オンラインでも同じ盤になる。既定でない種類の記録は、鍵の後ろに `@<id>` を付けて分ける（`easy@fog`・`easy:3@fog`）。`variants` のない種類は、画面も部屋の設定も今までと同じ
- 1つのゲームに1種類（パズル集にはしない）。ゲームごとに入口のページのカード・名前・PWA・曲・オンライン・利用者ごとの記録を持つ
- 種類の形（`generate`・`solve`・`check`・`hint`・`applyInput`・`render` など）は、パズル集のときと同じにした。種類のフォルダは、そのまま移せる
- オンラインの解きかけの盤面は `<頭>.race` に保存する（共通のロビーの参加情報 `<ゲーム>.online` と重ならないように）。今の問題の「待った」（新しい方から50個まで）と、ヒントを使った問題の番号も入れる
- 利用者ごとの記録：終わったときの知らせは `result-hook.js` の `onGameResult` の1か所に集める。今は netplay-kit の user-stats につなぎ、1人用は `recordResult`（ライバルがいれば勝ち負け、いなければ回数だけ。同じ問題の組は同じ id）を送る。オンラインは定義の `result` が順位を返し、サーバーが記録するので送らない。共通の記録の形が変わったら `result-hook.js` だけを直す
- 「続きから」の保存（`<頭>.save`・`<頭>.daily`・`<頭>.race`）は `storage.js` の `saveResume` で書く。書けなければ鍵を消してもう一度書き、だめなら消したままにする（古い局面から再開させない）。始めるときは `resumeFrom` で読み、再生できない保存は消さずに `<鍵>.broken` へ1世代だけ移す。`storage.js` は packages/storage の写し（`js/safe-storage.js`）を使うので、ゲームには `node packages/storage/scripts/sync.mjs <ゲーム>` も要る。CPU の強さの読み替えは packages/cpu-level の写し（`js/cpu-levels.js`）なので、`node packages/cpu-level/scripts/sync.mjs <ゲーム>` も要る。同じゲームを複数のタブで開いたときは、あとから書いたタブの保存が残る（後勝ち）
- オンラインの対戦の数は、最後に数えた対戦（`matchId` と `startAt`）を `<頭>.stats` に覚えて、結果の画面で読み直しても二重に数えない
- 早解きのサーバーは、端末から届いた盤面を操作の記録（`commands`）に残さない（盤面は `boards` にある）。ヒントの加算は端末の知らせによる（問題と解き方は端末にあるので、仕組み上は防げない）
- 端末の「記録」のダイアログ（`stats.js`）は、このゲームだけの記録で、サイト全体の記録とは別
- 1人用の記録は、解けた時点で付ける（結果の窓は少しあとに出すので、その間にホームへ戻っても残る）。「続きから」が再生できなければ、`notifyBrokenSave()` で知らせる
- オンラインで切れている間は、答えも途中の盤面も送らずに待ち、つながったら送り残しを送る（送るたびに接続を試して、知らせが出続けないように）
