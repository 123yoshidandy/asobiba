# 遊び方の図の入れ方

遊び方を文字だけで読んでも、手番で何が起きるかは掴みにくい。カタン（`games/katan/public/js/help-pictures.js`）のように、**ゲーム画面と同じ部品で小さな場面を描き**、節ごとに「この手番で何が起きるか」が一目でわかるようにする。

試作で当てたゲーム：azul（タイル・ボード。HTML に直書き）、love-letter（カード。help.js の文字列）、ticket-to-ride（地図・路線。help.js の文字列）。迷ったら、近い種類の試作を写す。

| ゲーム | 場面 | 部品 | 入れ方 |
|---|---|---|---|
| katan（手本） | 9＋文中の図柄 | board-view.js の SVG 部品 | `[data-pic]`＋`renderHelpPictures(root)` |
| azul | 8（盤の見方・取り方・先手・置き方・置けない段・壁へ移す・床・ボーナス）＋前からの得点の例 | 盤と同じ HTML のクラス（factory・line・slot・wall・cell・floor）とタイルの `<symbol>` | `[data-pic]`＋`renderHelpPictures(root)` |
| love-letter | 7（準備・手番・兵士・騎士・大臣・山札切れ・スパイ） | `cardFace`・`cardBack`（card-art.js）と好意の印 | help.js の文字列に `${pic('turn')}` |
| ticket-to-ride | 8（目的地・はじめに・カードを引く・路線を引く・複線・路線の点・最長路線・終わり） | 本物の `mapSvg` を viewBox で切り取る・`cardSvg`・目的地の札 | help.js の文字列に `${pic('claim')}` |

## 決まり

- **ファイル**：各ゲームの `public/js/help-pictures.js` に、場面を描く関数をまとめる。画像ファイルは足さない。ゲームの描画部品か、インラインの SVG で描く
- **形**：場面は HTML の文字列を返す関数にする（`SCENES = { take: () => '...' }`）
  - 遊び方が **HTML に直書き**：節の中に `<div data-pic="take"></div>` を置き、`export function renderHelpPictures(root)` で `[data-pic]` の中身を入れる。呼ぶのは、ゲームの初期化（タイトルの絵を描くところなど）で1回
  - 遊び方が **JS の文字列**（help.js など）：`export const pic = (name) => SCENES[name]()` を書き出し、文字列の中に `${pic('take')}` と直接書く
- **置き場所**：場面は、説明する文の**すぐ下**に置く（`h3` の直後ではなく、その手番の説明の段落や箇条書きのあと）。タブ（`packages/help-tabs`）は `h3` で区切るので、図は前の `h3` の節に入る。`h3` や `data-tab` は動かさない
- **1場面の形**：左に部品の図、右に短い説明の行（1〜3行）。幅が足りなければ、説明が図の下に回る（`flex-wrap`）
- **クラスの名前**（各ゲームの `style.css` に足す。ゲームごとに色を合わせる）

| クラス | 役目 |
|---|---|
| `.pic` | 1場面の入れ物（`display:flex; flex-wrap:wrap; gap`、上下の余白） |
| `.pic-panel` | 部品を載せる板（盤の色など。暗い画面でも部品が沈まないように） |
| `.pic-cap` | 説明の行（`flex: 1 1 120〜150px`、13〜14px） |
| `.pic-arrow` | 「→」 |
| `.pic-note` | 部品の下の小さな注記（「手札」「出す」「山」など。11〜12px） |
| `.pic-stack` | 縦に並べる場面 |
| `.pic-mark.ng`・`.pic-tag.out` など | 「置けない」「脱落」などの印。色だけでなく文字か記号を入れる |

- **文中の図柄**（カタンの `piece:`・`res:` のような、文の途中の小さな絵）は、資源・コスト・色の名前が何度も出るゲームだけでよい。入れるなら 16〜18px で、行の高さを崩さない（`vertical-align: -4px` ほど）
- **文章**：図に合わせて言い回しを少し整えるのはよい（例：「よく使う効果の例です」と1行足す）。**ルールの中身は変えない**。図の説明の行も、遊び方の文と食い違わないようにする（数字はゲームの定数から引く：`FLOOR_PENALTIES`・`ROUTE_POINTS`・`BONUS` など）
- **図の中身は計算で出す**：点数・置けるか・勝ち負けは、手で書かず、ゲームの判定の関数や定数から計算する（例：`scoreFor`・`validPlacements`・`regionPoints`・`trickWinner`・`cardPoints`）。ルールが変わっても図が追いつく。定数がない数だけ、遊び方の文の数字に合わせる

## 場面の選び方

1本あたり **4〜8場面**。次の順に選ぶ（上ほど大事）：

1. **手番の流れ**：手番でできることの1つ1つ（取る・置く・出す・引く）。「前 → 後」が見える形にする（azul の take、love-letter の turn）
2. **間違えやすい制限**：「置けない」「両方は取れない」「1枚で終わり」など。✕や薄い色で、できないことを見せる（azul の ng、ticket-to-ride の draw・double）
3. **点の数え方**：具体的な数字の例（「3 + 4 = 7点」「−1 −1 −2 = −4点」）。表がある点数は、長さや枚数を絵にした一覧にする（ticket-to-ride の points、azul の bonus）
4. **終わり方**：終わりの条件の印（列車が2両以下、横1列がそろう）
5. **盤の見方**：盤のどこが何か（azul の board）。初めての人が画面を見て迷う所だけ

選ばないもの：文で1行で済むもの（「目的」の節は、盤の見方か勝ち方の図があれば十分）、画面の操作の細かい説明（カタンの renderHelpSamples のような画面の見本は、ボタンが多いゲームだけ）。

カード効果の一覧が表になっているゲームは、表はそのまま残し、**よく使う・わかりにくい効果だけ** 2〜3場面にする（love-letter の guard・baron・countess）。

## 描画部品の探し方

```bash
cd games/<ゲーム>/public
ls js/                                        # board-view.js・card-art.js・art.js・render.js・view.js などの名前を探す
grep -n 'export function\|export const' js/*art*.js js/*view*.js js/render*.js 2>/dev/null
grep -n '<symbol id=' index.html | head       # azul のように index.html に SVG の symbol があるか
grep -n 'innerHTML = `' js/main.js js/ui.js | head   # 盤やカードを文字列で組み立てている所
```

- 書き出されている部品（`cardFace`・`mapSvg`・`cardSvg`・`numberToken` など）は、そのまま import して使う
- 部品が `main.js` の中の書き出されていない関数（azul の `tileSvg` など）なら、**1〜数行なら help-pictures.js に写す**（コメントで「main.js の ○○ と同じ」と書く）。`main.js` を import しない（読み込むと `init()` が走り、画面を作り始める）。長い関数なら、別のファイル（`view-parts.js` など）に切り出して両方から使う
- 書き出されていない部品の使い回し：
  - `this` をほとんど使わない描画メソッドは、`Class.prototype.method.call(obj, …)` で使い回せる
  - 地図をクラスで描くゲームは、画面の外の `div` に描かせ、`viewBox` で切り取る
  - 必要なら `ui.js` などの部品に `export` を足す（中身は変えない）
- 盤が HTML とクラスで描かれているゲーム（azul）は、**同じクラス名の要素を組み立てる**。大きさは CSS 変数（azul の `--t`・`--f`）を `.pic` の中で小さく上書きする
- 盤が大きな SVG 1枚のゲーム（ticket-to-ride）は、**同じ関数で全体を描き、`viewBox` を書き換えて一部を切り取る**。切り取りの縁で、関係のない都市名などの文字が半分に切れるので、場面に関わる名前だけを残す（ticket-to-ride の `cities`）
- 部品がない・画面の部品が大きすぎて使えないときだけ、インラインの SVG で描く。色と形はゲームの CSS 変数とそろえる

## 大きさ（スマホ縦 375px）

遊び方のダイアログの中身の幅は、スマホ縦でおよそ **300〜320px**。

- 1場面の図の幅は **300px 以下**。横に並べる部品の数 × 幅 ＋ 間 を足して確かめる（ticket-to-ride の表の5枚＋山は、46px × 6 で幅を超えたので 42px にした）
- 部品の大きさの下限：タイル・カードの図柄は **22px 以上**（カードは名前が読める幅。love-letter は 64×90px で「魔術師」が切れない）、地図や盤の切り取りは、文字が **12px 以上** に見える倍率（viewBox の幅 ÷ 表示の幅で割り戻す）
- 説明の文字は 13〜14px、注記は 11〜12px
- 手本のカタンの数字の札の列（幅 200px に10個）は小さめ。これより小さくしない
- 高さは 1場面 **200px 前後まで**（上限 230px）。それを超えるなら場面を2つに分ける。大きな地図の場面は、説明を2行に絞る（200px を超えやすい）
- `li` の中に図を入れると、幅が約20px狭くなる。`.pic` の幅はゲームによって 299〜323px

## 色覚・暗い画面への配慮

- **色だけで区別しない**：できる・できないは、金の枠＋「✕」の記号、斜線、「脱落」などの文字を添える。色の名前を言うときは、図柄の模様（azul のタイル）か、文字（「赤の3両」）も出す
- 強調は、枠（`outline`・`box-shadow`）と、少し持ち上げる（`translateY(-3px)`）で。光らせる動き（`animation`）は使わない（使う部品なら `prefers-reduced-motion` で止まることを確かめる）
- 暗いダイアログ（love-letter・ticket-to-ride）では、部品をそのまま置くと沈むことがある。`.pic` に薄い板（`var(--panel)` など）を敷き、カードや地図は明るい色のまま置く。明るいダイアログ（azul）では、盤の色の板（`var(--board)`）に載せる
- 図は飾りなので、SVG には `aria-hidden="true"`。意味は説明の行の文字で伝える（読み上げで図の意味が抜けないように）

## 1本あたりの手順

1. **読む**：遊び方の中身（`index.html` の `data-help-tabs` の中、または help.js）と、盤・カードを描く関数を読む。ヘッドレス Chrome で今の遊び方を1枚だけ撮って、タブの分かれ方を見る
2. **場面を決める**：節ごとに、上の「場面の選び方」で 4〜8場面を決める。名前は英小文字（`take`・`place`・`score`）
3. **書く**：`public/js/help-pictures.js` を作る。先頭のコメントに、何を描くかと場面の名前の一覧を書く（手本の3本と同じ形）
4. **入れる**：直書きなら `[data-pic]` を置いて `renderHelpPictures` を呼ぶ。JS の文字列なら `${pic('…')}` を入れる
5. **CSS**：`style.css` の遊び方の CSS の近くに、「遊び方の図（help-pictures.js）」の見出しのコメントを付けて、`.pic` などをまとめて足す。盤のクラスを使い回すときは、`.pic` の中だけで上書きする（盤の CSS は直さない）
6. **先読み**：`public/sw.js` の `PRECACHE` に `'js/help-pictures.js'` を足す（help.js か main.js の隣）。`node packages/pwa/tools/precache.mjs games/<ゲーム>`（puzzle-kit のパズルは `npm run sw`）で作り直す。`const CACHE` は変えない
7. **確かめる**（下）

## 確かめ方

```bash
npm run test:game -- <ゲーム>                 # PRECACHE のずれもここで落ちる
node scripts/standards.mjs --check <ゲーム>
node packages/help-tabs/scripts/sync.mjs check --all
```

1本ずつ前面で流し、終了コードを見る（パイプで `grep` しない）。`test:game`・`standards`・`sync.mjs` は、1回に1本ずつ渡す。

- **確かめのスクリプトは、ヒアドキュメントの `.mjs` にする**：シェルの `node -e "…"` の二重引用符の中の `$(...)` はシェルが先に展開してしまう。zsh では `${PIPESTATUS[0]}` が空になる（`pipestatus` を使う）
- **遊び方の入れ物は `dialog` と限らない**：dominion は `#modal-body`、mahjong は `#overlay-help`、pandemic・forbidden-island などは `#sheet`、wordle・pokemon-ierukana・panel-de-pon・mine-blocks・ubongo は `div`。入れ物と開くボタンを指定して確かめる。開くボタンは `#open-help-title` を先に探す（`[aria-label=遊び方]` が別の要素に先に当たることがある）
- **撮るとき**は、ダイアログの高さを中身の `scrollHeight` に合わせる（そうしないと最初の1画面分しか撮れない）。画面いっぱいに開くダイアログ（viticulture）も同じ
- ヘッドレス Chrome は `--window-size=390` でも幅 500 で描くことがある。幅は `scrollWidth` と `innerWidth` で確かめる
- **文字の切れの判定**は、文字の入った要素に絞る。次は問題なしとする：飾りを `overflow` で隠す部品（hanabi・splendor のカード）、部品の作りによる 1〜2px の高さのあふれ。help-tabs が読み上げ用に 1px に隠した `h3`（`.help-tabs-sr`）は除く

画面は、ヘッドレス Chrome でスマホ縦（375×667、`Emulation.setDeviceMetricsOverride`）にし、遊び方を開いて見る。`packages/netplay-kit/tools/chrome.mjs` の `launchChrome({ port })` を使う（ポートは使う前に `lsof -nP -iTCP:<port> -sTCP:LISTEN` で空きを確かめる。8080 は使わない）。ゲームを配る簡易サーバーは `.mjs` に `text/javascript` を返す。

- **全部のタブを1枚に**：開いたあと `document.querySelectorAll('dialog[open] [role=tabpanel]').forEach(p => p.hidden = false)` で全部の中身を出し、ダイアログの `max-height` と中の `overflow` を外して、画面の高さをダイアログに合わせて撮る。これで1本1枚で済む
- **数字で確かめる**（画像を何枚も見ない）：
  - `document.documentElement.scrollWidth <= innerWidth`、ダイアログの `scrollWidth <= clientWidth`
  - `.pic` ごとの幅と高さ（幅が中身の幅を超えていない、高さが 200px 前後まで）。子の要素の右端が `.pic` の右端を超えていない（SVG の中の要素は除く。切り取った地図の外の要素は、見えないのに数に入ってしまう）
  - カードの名前などが切れていない（`scrollWidth > clientWidth` の要素がない）
  - 切り取った SVG の文字が、枠をまたいでいない（`getBBox()` と viewBox を比べる。ダイアログが開いていないと 0 になる）
  - コンソールにエラーがない
- 画像を見るのは、1本あたり1枚（直したら数字で確かめ直す）

## 気をつけること

- **盤のクラスを使い回すと、盤の大きさの決まりもついてくる**：azul の `.lines` は `grid-template-rows: repeat(5, …)` なので、1段だけ描くと5段分の高さの空白ができた。1段用のクラス（`.pic-one`）で上書きした
- **縦並び（`flex-direction: column`）の中の `.pic-cap`**：`flex: 1 1 140px` の 140px が高さとして効き、大きな空白ができる。縦並びの中では `flex: none` にする
- **板の中の折り返し**：`.pic-panel` に `flex-wrap: wrap` を付けると、段と壁のように横に並べたい部品が上下に離れる。板の中は折り返さず、縦に並べたい板だけ `flex-direction: column` にする
- **SVG の id の重複**：部品が `<defs>` の中で id を作る（ticket-to-ride の機関車の `#rainbow`）と、同じ id が何度も出る。中身が同じなら見た目は変わらないが、違う中身の id を作る部品は、図の中で id を変える
- **遊び方を描く時点**：help.js の文字列は、読み込んだときに1回だけ作られる。図の中に、遊ぶ人の名前や設定（人数など）を入れない
- **`h3` の数を変えない**：図に見出しを付けたくなっても、`h3` は使わない（タブが増える）。小見出しが要るなら `h4` か `.pic-note`
- **箇条書きの途中に図を入れる**：`<ul>` を閉じてから図を置き、続きは新しい `<ul>` で始める（`<ul>` の中に `<div>` を置かない）。`<ol>` を分けるときは、続きの `<ol>` に `start` を付けて番号を続ける
- **`.pic` というクラスが、すでに使われていないか先に grep する**：star-realms には `span.pic` があり、図は `div.pic` に絞った
- **`.pic .chip` のような上書きは、盤のマスの中の部品にも効いて、はみ出す**。図の入れ物ではなく、図の直下の要素に絞る
- **文中の図柄が、盤の CSS で `display:block` になっていることがある**：説明の行の中では `inline-block` に上書きする
- **画面の高さで部品が縮むゲーム**（sky-team）：`.pic` の中で大きさを指定する
- **`module` でないスクリプトのゲーム**（mine-blocks）：`import`・`export` が使えないので、グローバルの関数にする。canvas の部品（panel-de-pon）は `toDataURL` で `img` にして入れる
- **共通の部品は触らない**：`packages/help-tabs`・`public/js/help-tabs/` の写しは直さない。puzzle-kit のパズルの遊び方は `packages/puzzle-kit` の `helpHtml()` が作るので、図は組 G で足し済み
- **他の担当の変更**：作業フォルダには、ほかの担当の書きかけの変更がある。`index.html`・`sw.js`・`style.css` は Edit ツールか node の短いスクリプトで、変える所だけを置き換える（ファイル全体を書き直さない）

## 展開の組み分け（完了）

試作の4本（katan・azul・love-letter・ticket-to-ride）のあと、残り125本を種類ごとの7組で展開した。129本すべてに図が入っている。

| 組 | 種類 | 本数 | 状態 |
|---|---|--:|---|
| A | カード（軽い） | 20 | 完了 |
| B | カード（重い・効果が多い。効果は2〜3場面に絞る） | 17 | 完了 |
| C | ボード（資源・ワーカー・エンジン） | 20 | 完了 |
| D | ボード（地図・コマ・協力） | 20 | 完了 |
| E | タイル・ダイス | 20 | 完了 |
| F | アブストラクト・単独のパズル | 18 | 完了 |
| G | puzzle-kit のパズル（`packages/puzzle-kit` の `helpHtml()` に「ルールの例」の口を作り、各パズルの盤で 4〜6場面） | 10 | 完了 |

新しいゲームに足すときは、種類の近い完了済みのゲームを手本にする：

- カード：love-letter・coloretto
- 地図：ticket-to-ride・brass-birmingham・concordia・scythe
- タイル：carcassonne・patchwork
- ダイス：bang-dice
- パズル：puzzle-kit の examples
- アブストラクト：chess・shogi
- canvas：panel-de-pon
- `module` でないスクリプト：mine-blocks

遊び方の入れ物が独自のゲームや、`details`・スライドの遊び方は、docs/help-tabs.md の「当てなかったゲーム」と「`id="help"` がない」の行を見て、入れ物を探してから当てる。

## 残っている小さな課題

- scythe の地図の「M」が約 9px で、下限の 12px より小さい
- mahjong の牌は 22px の下限ぎりぎり
- ticket-to-ride の最初の場面は、高さが 308px（上限 230px を超える）
