# スマホ対応と画面の崩れの検査

対象はスマホ（縦持ち・横持ちのどちらでも遊べる。主に遊ぶ向きは決めておく）。PC でも遊べればよい。項目として備えるものは [standards.md](standards.md)（`no-zoom`・`touch-css`・`rotate`・`manifest` など）に定義があるので、ここでは、作るときの決まりと、画面の検査（layout-check）の見方を書く。

## 最初から入れておくもの

- **向きは、manifest では `any` にする。** 縦持ちでも横持ちでも遊べるようにするのが今の方針（ほとんどのゲームが `any`。例外は、縦に固定した mine-blocks・panel-de-pon・spit・spite-and-malice）。`standards.orientation: "any"` の宣言は、manifest が `any` なら要らない
- **主に遊ぶ向きは、`package.json` の `layoutCheck.orientation`（`portrait`・`landscape`）に書く。** 横が主なゲーム（dominion・mahjong・concordia・pandemic・pokemon-card-game）は `landscape` と書く。省くと縦。layout-check の既定のスマホの大きさ（縦 390×664 か横 844×390）がこれで決まる。もう一方の向きの配置も作り、`--sizes all` で確かめる
- **一番小さいスマホに、スクロールなしで収める。** 見る大きさは、縦 375×667（Safari のバーが出た状態で約 375×548）、横 667×375・844×390。320 幅は対象にしない。収まったかは、数値で測る（「収まった気がする」で済ませない）
- viewport は `width=device-width, initial-scale=1.0, maximum-scale=1, user-scalable=no, viewport-fit=cover`
- Pointer Events に統一する。ドラッグは `setPointerCapture` を使う
- **ゲームのキーボード操作は作らない。** 操作はタッチとマウスだけにし、遊び方や README にもキーの案内を書かない。文字の入力欄の Enter と、ブラウザが標準で持つ動き（Tab の移動、button を Enter・スペースで押す、dialog を Esc で閉じる）はそのまま使う
- **閉じられると困る窓（結果・必ず選ぶもの・返事待ち）には、`index.html` の `<dialog>` に `closedby="none"` を付ける。** `cancel` を `preventDefault` するだけだと、Esc や Android の「戻る」を続けて2回押したときに閉じてしまう。対応していないブラウザのために、`cancel` の `preventDefault` も残す
- CSS：
  - ゲームの画面は `touch-action: none`（スクロールさせる画面だけ `pan-y`）。`html` は `touch-action: pan-x pan-y`
  - `overscroll-behavior: none`（`html`・`body`）、スクロールする一覧は `contain`
  - 高さは `100dvh`、余白は `env(safe-area-inset-*)`
  - `-webkit-touch-callout: none`・`-webkit-tap-highlight-color: transparent`。`contextmenu` は入力欄以外で `preventDefault`
- 入力欄の `font-size` は 16px 以上（iOS が触ると拡大するのを防ぐ）
- `prefers-reduced-motion` のときは、動きを止めるか静止画にする
- AudioContext は、ユーザー操作のあとで初期化する（音は共通の `packages/sound` が、最初のタップ・クリック・キー入力のあとに鳴らし始める）。音を出す・消すボタンは、`class="sound-toggle"` の「サウンド」1つ。BGM と効果音の大きさ（小・中・大）は一覧の設定で選び、エンジンが読む。`player.context` に自分で音をつなぐゲームは `Sound.savedVolume()` の倍率を掛ける

## ズームとスクロール

- 長押しの選択状態・コピーのメニュー・ダブルタップの拡大は、`pwa.js` が入れる共通の CSS が止める（`user-select` は iOS 用に `-webkit-` 付き。packages/pwa の README）。ゲームの CSS に書く必要はない。コピーさせたい文字だけ、`class="selectable"`（入力欄は何もしなくてよい）
- `html` に `touch-action: pan-x pan-y` を付けて、2本指の拡大を止める。iOS 用に、`gesturestart` を `preventDefault` する（`pwa.js` の `preventZoom()`）
- 盤面など、操作に使う要素の `touch-action: none` は残す
- スクロールする一覧に `overscroll-behavior: contain`。iOS で、一覧の端からのスワイプが `body` に取られて、スクロールが効かなくなるのを防ぐ
- **`document` に `passive: false` の `touchmove` を付けない。** スクロールの始まりが遅れる
- 確かめ方：ヘッドレス Chrome の `Input.synthesizeScrollGesture` でスクロールさせ、`scrollTop` が変わるかを見る

## 縦と横

### 縦画面に収める

- `body` を `100dvh` に固定して `overflow: hidden`、ゲーム画面は縦の flex にする
- 残りの高さを使う領域は `flex: 1`。中の正方形のグリッドは `container-type: size` を付け、`min(100cqw, 100cqh)` で大きさを決める
- 親指で押す自分の盤面は、画面の下側に置く。相手の盤面は上に小さく置き、幅を固定する
- 盤面のマスの大きさを JS で決めるときは、幅と高さの両方の制約から決める。上にボタンを足したら、その高さを引いて計算し直す
- `calc(100dvh - 他の部分の高さ)` の引く値は、見積もりで決めず、実測で詰める

### 横画面に収める

- 手札と操作のボタンは、画面の下（親指の届く位置）に固定する。状態は上部のバーに常に出す
- 低い横画面だけを詰めるには `@media (orientation: landscape) and (max-height: 500px)`
- 縦の幅を節約する。メニューは左右の縦の列に置き、カードは横長にする
- 盤面は画面の中央に置く。左の列の幅を「右の欄の幅 − メニューの幅」にして、盤面の中心を画面の中心に合わせる

### 縦持ちで横のゲーム（標準の `rotate`）

横画面で作ったゲームも、縦持ちのスマホで遊べるようにする（#76）。dominion・mahjong・concordia・pandemic・pokemon-card-game は、画面を回さず、`@media (orientation: portrait)` で縦に積む配置を出す。manifest の `orientation` は `any` にし、主に遊ぶ向き（横）は `layoutCheck.orientation: "landscape"` に書く。

- **縦の配置は、CSS の `@media (orientation: portrait)` のブロックにまとめる。** 横の CSS と JS は変えない。縦だけで要る切り替え（拡大・タブなど）を足すときも、横では何もしない
- **上から、操作のボタンの行、盤面、手札と操作の順に積む。** タッチで押せる大きさ（44px 以上）を保つ。カードや牌の文字が読める大きさを下限にし、足りないぶんは、横スクロール（手札・サプライ）か、拡大・移動（地図）で見せる
- **大きな地図は、縦では、ピンチ・ドラッグ・＋/－/全体のボタンで見る形にする**（concordia・pandemic の `js/map-zoom.js`。元は `packages/ui-parts`。SVG の viewBox を動かす。横では何もしない）
- **画面を回して描く方法（`body` を `rotate(90deg)` する）は使わない。** 座標の補正が要り、`<dialog>` は別に回す必要があり、回した要素の中では `touch-action: pan-y`・`pan-x` が効かないなど、壊れやすい
- **端末の向きを固定する処理（`screen.orientation.lock`・`requestFullscreen`）は使わない。** 縦でも遊べるので要らない
- 横専用にするゲームは、manifest の `orientation` を `landscape` にし、縦持ちのときは「スマホを横にしてください」の案内を出す（標準の `rotate`。`.rotate-hint`、`@media (orientation: portrait) and (pointer: coarse) and (max-width: 599px)`）。manifest の `orientation` は、ホーム画面から開いたときにしか効かないので、ブラウザで開いたときは、この案内が要る。今は manifest が `landscape` のゲームがなく、`rotate` はどのゲームでも n/a になる。同じく、`portrait` に固定したゲームの反対の向きは、検査で「参考」になる

### 高さと揺れ

- 残りの高さを使う領域の上に置く要素は、状態で高さが変わらないようにする（`min-height` ではなく `height` で固定）。高さが変わると、下の盤面が縮んで揺れる
- **状態で長さが変わるラベル**（上部バーの「山札をめくった N 回」、プレイヤー名、手番の案内など）は、縮んで省略記号で切れるようにする（`min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis`。フレックスの子は `flex: 0 1 auto` か `flex: 1 1 auto` で縮められるようにする。手本は cassino・spit の `style.css`）。始めた直後の短い文言だけで確かめると、遊び進めて長くなったときに、はみ出して主要なボタンに重なる。layout-check は、開始してプレイ中の画面も測る
- 2列の配置で、左右の列が同じスクロールの範囲にあると、一緒に動いて「変」に見える。各列に `overflow-y: auto` と `max-height: 100%` を付け、親は `overflow: hidden`

## タッチ操作と CSS の落とし穴

- ドラッグの操作には、「タップで選び、置く場所をタップする」操作も用意する。置いたものは、タップで外せるようにする
- 長押しとタップを使い分けるときは、しきい値（150ms など）を設ける。カードゲームは「タップで操作、長押しで説明」
- **長押しのあとの余計な `click` を捨てる。** 長押しで開いたダイアログのボタンを、指を離した直後の `click` が押してしまう。capture で1回だけ捨てる（pokemon-card-game の `ui/press.js`）
- 「フィールドの外」のタップを操作に使うときは、ボタン・入力欄・オーバーレイを `closest()` で除外する。新しい UI を足すたびに一覧へ足す
- 押す場所の高さは 24px 以上（layout-check で未満は NG）、44px 前後が目安
- 同じ部品を `div` と `button` の両方で作ると、`button.tile` が `.cell` に勝つ。`.cell.tile` のように詳細度をそろえる
- グリッドの子に `aspect-ratio` を付けると幅いっぱいに伸びない。`width: 100%` を明示する
- ブラウザ標準の `select` は、端末で位置がおかしくなることがある。選択肢が少ないなら、切り替えボタン（セグメント）にする
- `background-attachment: fixed` は iOS で効かない。効かなくても破綻しないようにする
- CSS の背景に使う SVG の data URI には `width`・`height` を付け、`background-size` も縦横とも指定する（付けないと Safari でずれる）
- 既存のクラス名とぶつけない（`.hint` と `.recommended` の取り違えなど）
- **知らせ（`.toast`）の幅**：`left: 50%` で中央に置くときは、`width: max-content` と `max-width` を必ず組にする。幅を書かないと、左端から右の残り（画面の半分）までに縮み、短い文でも折り返す。ヒントの知らせは、光らせた所に重ねない（重なるときだけ上へ移す手本は couple・wagashi-match の `toastTop`）

## PWA

ホーム画面に追加すると、全画面で開き、オフラインでも遊べる。共通の部品は `packages/pwa`（`sw-core.js`・`pwa.js`、README に移し方がある）。標準の `manifest`・`icons`・`sw`・`sw-register`・`pwa-test`・`offline-font` が定義。

- **`manifest.webmanifest`：** `display: fullscreen`、`orientation`、192・512・maskable のアイコン。`start_url`・`scope` は `./`
- **`sw.js`：** ゲームの設定（`const CACHE`・`PRECACHE`）だけを書き、`importScripts('js/sw-core.js')` で本体を読む（`pokemon-card-game` だけは、本体が独自（字体の処理の書き方が違う）の `sw.js` のまま）。`PRECACHE` は `node packages/pwa/tools/precache.mjs games/<ゲーム>` で `public/` から作り直し、`check-games.mjs` が全ゲームの食い違いを見る。自分のファイルはネットワークを先に（直したらすぐ反映される）、字体はキャッシュを先に使う
- **キャッシュの名前（`azul-v1` など）は、直すたびに変えない。** ネットワーク先の作りなら、変えなくても新しい版が届く。変えると、前の版が入れた分が消え、かえってオフラインに弱くなる。ほかのゲームのキャッシュは消さない（`CACHE_PREFIX`）
- 写しや JS を足したら、`PRECACHE` に足す（`describePwa` が、ファイルの有無と先読みの漏れを見る）
- **字体のファイルは、最初の訪問ではキャッシュに入らない**（Service Worker が動く前に読み込みが終わるため）。2回目の訪問から入る。それまでのオフラインは代わりの字体で表示されるので、崩れないことを確かめる
- ステータスバー：safe-area の余白を取っていないゲームは `apple-mobile-web-app-status-bar-style` を `black` にする（`black-translucent` だと画面がバーの下に潜る）
- **アイコン：** `favicon.svg`・`favicon.png`（64×64、透過）・`apple-touch-icon.png`（180×180、**透過なし**。背景色で塗り、絵は 136px ほどを中央に）・`icon-192.png`・`icon-512.png`・`icon-maskable-512.png`
  - 絵はゲームの見た目を縮めたもの。16px でも見分けられるよう文字は入れず、暗い色は暗いタブに溶けるので避ける
  - 絵の SVG（`viewBox="0 0 64 64"`、背景なし）から6つを作る道具が `packages/puzzle-kit/tools/icons.mjs`（`node packages/puzzle-kit/tools/icons.mjs <ゲーム> <絵.svg>`。もとはパズルのゲーム用）。透過かどうかは、画素を読んで確かめる
  - 絵文字だけの data URI のアイコンはやめる（ホーム画面のアイコンがなくなる）
  - ブラウザは前のアイコンをしばらく覚えているので、差し替えてもすぐには変わらない
- 本当のオフラインの確かめ：ページ側の `Network.setBlockedURLs` では、読み込みが Service Worker に届く前に止まる。Service Worker のターゲットに接続して、その接続の側で止める

## 見た目と文言の指針

### 文言（日本語）

- 対象は大人。子ども向けの言い回し（ひらがなの多用、「〜しよう」の多用）は使わない
- 一般的なゲームの用語を使う：1人プレイ、ノーマル／ハード、リトライ、再戦、ON／OFF、タイム
- 短く、ゲームの言葉で書く。UI の仕組みの言葉（「光るマスに置く」）や、コロンで区切った硬い表示（「あなたの番：」）は避ける
- 説明の文は、見出しや補足を足しすぎない。遊びに関係ない情報（何ターン目か、1対1での手番の表示）は出さない
- 押せない間は、案内を出さず、何も光らせない。押せるものだけを金色の輪などで縁取る
- 画面・コミット・README は日本語

### 見た目

- はっきり見せる。半透明より、くっきり表示する
- タイトルは1色で、濃すぎない色にする。文字のグラデーション、1文字ずつ色を変えたタイトルは避ける
- 背景は、淡いグレー1色にせず、ゲームの世界の色（フェルト、藍色のグラデーション、生成りに水玉など）に合わせる。原作のイメージカラーと合わない色は避ける
- 数ピクセルのずれに気を付け、アイコンは見た目の重心で中央に合わせる
- アイコンは、絵文字より、線で描いたシンプルな SVG（`viewBox="0 0 24 24"`、`stroke: currentColor`、22px ほど。`aria-label` と `title` を付ける）。ON と OFF を切り替えるボタンは、OFF のとき色を薄くして斜線を重ねる
- 並ぶ主要なボタンは、どれも塗りつぶして色で区別する。角を丸くし、下の縁を見せて、押すと沈む形
- スクロールしないと押せない操作を作らない。よく押すボタンは、最小の画面でも見える位置に置く
- 確認のダイアログは、失うものが大きいときだけにする（オンライン対戦の途中で抜けるとき、など）
- 動きは、何が起きたかを伝えるものだけ。タイトルの絵が跳ねる、盤面が浮くなどは避ける。マスごとにばらばらに動かさず、かたまり（ピース）単位で動かす。揺れやガタつきは出さない
- タイトル画面は、大きなタイトルとゲームを連想する絵を主役にする。絵や見本は、実際のゲームの状態の上に描く。ゲーム内のプレイ中の画面とは別に、タイトル画面にだけ上部バー（`.title-bar`。左に一覧へのリンク、右に遊び方・音・要望）を、常に画面の上端に固定して出す（書き方は [standards.md](standards.md) の title-bar）。プレイ中の画面は最小限にし、ホームに戻るボタン（家のアイコン）と遊び方を置く

### 操作の案内と演出

- 文で案内するより、光らせる。押せるもの（山札、取れるタイル、置けるマス）を金色の輪で縁取り、ゆっくり点滅させる。案内は枠で囲んで目立たせるより、ログの1行として控えめに流す
- できることが1つだけなら、自動で行う。少し間（0.6秒ほど）を置き、実行する直前に状態をもう一度確かめる
- 何が起きたかを、動きで見せる。引く・置く・取る・入れ替えるで、要素が元の位置から行き先へ飛ぶ。CPU や相手の手も同じ動きで見せる。遠いほど高い弧を描き、着いたら小さく弾ませる。置いたピースは上から落とす
- クリアの演出が終わってから、結果の画面を出す。紙吹雪のような演出は、時間が来たら必ず消す（裏のタブで残らないように）。連鎖や同時消しは、バッジで見せる
- 遊び方は、タイトルとプレイ中の両方から開ける。閉じたら元の画面に戻し、選択の途中なら選択を出し直す。載せるのは、目的・操作・手番の流れ・終わり方・コツ
- 選ぶものが多い設定（拡張のセットなど）は、別の画面に分け、各項目に短い説明と難しさ（★1〜3）を付ける

### 色覚と読みやすさ

- **色だけで区別しない。** できる・できないは、枠に「✕」や斜線、文字を添える。ゲームの色は、図柄の模様（azul のタイルなど）や文字を添える
- 強調は、枠と少し持ち上げる動きで。光らせる動きを使うときは `prefers-reduced-motion` で止める
- 小さく表示する盤面（相手の盤面）は、絵を省いて太い数字だけにする。大きさは `cqw` で決める
- 名前に「（CPU）」を付けると小さな枠で切れる。名前で区別できるなら付けない
- 遊び方の図の入れ方は [help-pictures.md](help-pictures.md)、タブは [help-tabs.md](help-tabs.md)

## タイトル画面の寸法

全ゲームで同じ値を使う。文面は `scripts/standards/title-size.mjs`（標準の `title-size`）。ロゴの絵・配色・書体・字間はゲームごとでよい。

| 対象 | 値 |
|---|---|
| 見出し `l`（短い題。多くのゲーム） | `clamp(28px, min(11.3vw, 7dvh), 44px)` |
| 見出し `m`（1行で `l` に収まらない題、改行して2行にする題） | `clamp(24px, min(8.7vw, 6dvh), 34px)` |
| 見出し `s`（`m` でも収まらない題） | `clamp(20px, min(6.7vw, 5dvh), 26px)` |
| 開始ボタン | 幅 328px（入れ物が狭ければ全幅）、高さ 44px 以上。高さ 500px 以下（横持ち）では 200px にして、ほかのボタンと横に並べる。続きから・オンラインなどは、横に並ばなければ次の行 |
| 上部バーの一覧へのリンクと右のボタン | 幅・高さとも 44px 以上 |

段階は、題を 375px 幅で1行に書いて収まる、いちばん大きいものを選び、`h1` の `data-title-size` に書く。タイトル画面を JS で作るゲーム（dominion・panel-de-pon）は、CSS に `#screen-title h1` の大きさを直接書く。

遊び方を選ぶボタンが並んで、それが開始を兼ねるゲーム（golf-solitaire・mine-blocks・panel-de-pon）は、開始ボタンの幅の対象外（並べたまま全幅を分ける）。

## 画面の検査（layout-check）の見方

`scripts/layout-check.mjs` が、ゲームをヘッドレス Chrome で開き、画面の崩れを数値で確かめる。決まりと閾値は [standards.md](standards.md) の「ブラウザでの画面の検査」、判定は `scripts/layout-check-rules.mjs`。流し方は [testing.md](testing.md)。

- 大きさは3つ：`portrait`（390×664）・`landscape`（844×390）・`desktop`（1280×800）。手元は、主に遊ぶ向き（`layoutCheck.orientation`。なければ manifest が `portrait`・`landscape` のときはその向き、それも決めていなければ縦）のスマホ1つだけ。`--sizes all` で3つ（manifest が `any` のゲームは、どの向きも NG に数える）
- 結果は `--out` のフォルダ（省くと一時フォルダ）の `results.md`・`results.json`・失敗した画面の PNG。NG があれば終了コード 1
- 問題の種類は `layout-check-rules.mjs` の `KINDS`。

| 区分 | 種類 | 見方 |
|---|---|---|
| NG | `load`・`console-error`・`request-failed` | 読み込めない、例外、読み込みの失敗。コンソールのエラーを直す |
| NG | `h-overflow` | ページの幅が画面より広い。はみ出す要素を `scrollWidth` で探す |
| NG | `missing`・`offscreen`・`small` | 主要な要素（一覧へのリンク・音の切り替え・開始・遊び方）が、ない・画面の外で届かない・高さ 24px 未満 |
| NG | `overlap`・`covered` | ほかの操作の要素と重なる、ほかの要素に覆われている。重なる相手と位置を直す |
| NG | `start-failed`・`portal-in-play` | 開始のボタンを押しても始まらない、プレイ中に一覧へのリンクが見える |
| NG | `audio-on`・`audio-off` | 開始のあと BGM が流れない、切り替えを押しても止まらない |
| 注意 | `v-overflow`・`tap-size`・`bgm-covered` | 縦にスクロールする、押す場所が 44px 未満、プレイ中の BGM の切り替えがダイアログに覆われる。数えるだけで落とさない。縦のスクロールは、主要な要素に届くかで判定する |
| 参考 | 向きに合わない大きさ | manifest が portrait のゲームのスマホ横などは、NG に数えない（manifest が any のゲームは、どの大きさも NG に数える） |

- 結果の表には NG と参考の組だけが出る。注意は種類ごとの件数。すべては `results.json` にある
- 開始や BGM の切り替えを標準の id・文言で見つけられないゲームだけ、`package.json` の `layoutCheck`（`start`・`help`・`bgmToggle`・`portalOpen`）で手がかりを渡す。主に遊ぶ向きの `orientation` も、この `layoutCheck` に書く
- **数値が OK でも、画像を見る。** 文字の重なり、文字の小ささ、スクロール位置、絵とゲームの食い違いは、画像でしか分からない
- 外への要求（Google Fonts）は止めて、代わりの字体で描く。本来の字体での見た目は、必要なら止めずに撮って確かめる
