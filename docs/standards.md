# ゲームの標準

あそびば（asobiba）のゲームは、作った時期と作りがまちまちで、同じ「完成」でも備えているものが違う。この文書は、どのゲームも備えるものを1か所で決める。項目の定義の元はこの文書で、判定は `scripts/standards/`（入口は `scripts/standards.mjs`。rules.mjs が項目と判定、scan.mjs・files.mjs が走査、evaluate.mjs が判定の実行、render.mjs が表の出力）、今の達成状況の表は `node scripts/standards.mjs` が作る（`_site/standards-status.md`。リポジトリには置かない。公開の Job summary にも出る）。

## 段階

| 段階 | 意味 | 扱い |
|---|---|---|
| 必須 | どのゲームも備える | `node scripts/standards.mjs --check` で落とす。`scripts/check-games.mjs` からも呼ぶので、CI（test.yml）でも落ちる（公開の pages.yml は `--skip-standards` で省き、止めない）。当てはまらないときは、理由を書いて宣言する |
| 推奨 | 備えるのがよい | 表に出して、順に直していく。落とさない |
| ゲームによる | 当てはまるゲームだけが備える | 表に出す。当てはまらないゲームは宣言で n/a にする（宣言がなければ ✗ のまま表に出る）。落とさない |

項目を足したり段階を変えたりするときは、この文書の表と `scripts/standards/rules.mjs` の `ITEMS` を一緒に直す（`scripts/standards.test.mjs` が、id・名前・段階の食い違いを見つける）。

## 当てはまらない項目の宣言

ゲームの `package.json` に `standards` の欄を書く。入口のページの情報（`portal`）とは分ける。

```json
"standards": {
  "skip": { "resume": "リアルタイムの落ち物パズルで、途中で止めて後から続ける遊び方をしない" },
  "orientation": "any"
}
```

- `skip`：当てはまらない項目の id と、その理由。理由の文字列は必ず書く（空や文字列でないものは誤りとして `--check` で落とす）
- `orientation`：`"any"` だけ書ける。manifest の `orientation` が `any` なら要らない（manifest が `any` のゲームは、書かなくても標準の `orientation` を満たす）。主に遊ぶ向きは、ここではなく `layoutCheck.orientation`（下の「標準の id で見つからないゲームの手がかり」）に書く。縦に固定するなら manifest に `portrait` と書く
- 決めた欄（`skip`・`orientation`）以外や、標準にない項目の id は誤りとして落とす
- 足りないものを隠すために宣言しない。「作っていない」は ✗ のままにして直す
- `requires` のある項目（下の表の「判定の方法」に「◯◯ が n/a なら n/a」と書いたもの）は、もとの項目を宣言すれば自動で n/a になる。たとえば `cpu` を宣言すれば、`cpu-level`・`cpu-rng`・`cpu-match` も n/a になる
- 宣言がなくても、判定の条件で n/a になる項目がある（Google Fonts を使わないゲームの `offline-font`、landscape でないゲームの `rotate` など。表に書いた）

今の宣言の一覧は、達成状況の表（`node scripts/standards.mjs`）の「宣言」の節にある。宣言と一緒に、宣言がなかったときの判定も出すので、✓ になっている宣言は外せる。

例外として決めているもの：

- **独自の音**：今は、どのゲームも共通の音のエンジン（`packages/sound`）を使う（lucky-numbers・mine-blocks は 2026-11-28、panel-de-pon は 2026-12-09 に移した）（`packages/sound/README.md`）。判定に残る独自の音（`js/sound.js`）の扱い（`sound-toggle`・`effects` と layout-check の分岐）は、当てはまるゲームがない
- **リアルタイム**：panel-de-pon は、`resume`・`replay`（と `replay-test`）・`undo` を n/a にする
- **CPU のいないパズル**：mine-blocks・wordle は、1人で解くパズルで、競う相手はオンラインの人だけ。`cpu`（と CPU の項目）と、問題と入力がそのまま局面になるので `replay`（と `replay-test`）を n/a にする

## 項目

「判定の方法」は `scripts/standards.mjs` がしていること。判定はファイルの文字列を見るだけなので、誤ることがある。**要統一** は、書き方がゲームによって揺れていて判定が確かでない項目で、そろえる書き方を下の「要統一の決まり」に書いた。今はまだ各ゲームをそろえていないので、判定は今ある書き方を広く認めている。そろえ終えたら、判定を決まりの書き方だけに絞る。

公開するフォルダ（`<公開>`）は `public/`（どのゲームも `public/` に置く）。

| # | id | 名前 | 分類 | 段階 | 定義 | 判定の方法 |
|--:|---|---|---|---|---|---|
| 1 | manifest | manifest の必須項目 | PWA | 必須 | `manifest.webmanifest` に name・short_name・start_url・scope・display・background_color・theme_color・lang と、192・512（any）・maskable のアイコンがある | manifest を JSON で読む |
| 2 | orientation | 向きの宣言 | スマホ | 必須 | 縦向き・横向き・どちらでもよい、のどれかを宣言している。今の方針は manifest が `any`（縦横どちらでも遊べる） | manifest の `orientation` が portrait・landscape・any か、`standards.orientation` が `"any"` |
| 3 | icons | アイコン一式 | PWA | 必須 | `favicon.svg`・`favicon.png`・`apple-touch-icon.png`・`icon-192.png`・`icon-512.png`・`icon-maskable-512.png` が `<公開>` の直下にあり、index.html が読む | ファイルの有無と `rel="apple-touch-icon"`・`rel="manifest"`。大きさは describePwa が見る |
| 4 | sw | service worker の先読み | PWA | 必須 | `sw.js` に `const CACHE` と `const PRECACHE` があり、先読みのファイルがすべてあり、`js/` の下の JS（netplay-kit の写しを除く。音のエンジンと曲は含む）をすべて先読みする | `sw.js` の正規表現とファイルの有無。キャッシュの名前の重なりと、ほかのゲームのキャッシュを消さないことは check-games.mjs が見る |
| 5 | sw-register | service worker の登録 | PWA | 必須 | 起動のときに service worker を登録する | JS・HTML の `serviceWorker.register` |
| 6 | pwa-test | PWA のテスト | 品質 | 必須 | テストで `describePwa`（packages/test-kit）を呼び、すべての検査を通す | テストの `describePwa` があり、`pending: [...]`（まだ満たさない検査を it.todo にする）が空。**要統一** |
| 7 | offline-font | 字体のオフライン | PWA | 推奨 | Google Fonts を読むなら、`sw.js` がその字体をキャッシュする | index.html の `fonts.googleapis` と、sw.js の `FONT_HOSTS`・`fonts.gstatic`。Google Fonts を読まなければ n/a |
| 8 | portal-link | ゲーム一覧へのリンク | 画面の流れ | 必須 | タイトル画面に `<a class="… portal-link" href="../" aria-label="ゲーム一覧" title="ゲーム一覧"><img class="portal-logo" src="js/asobiba-logo.svg" alt="" width="32" height="32"></a>` がある（JS で作ってもよい）。見た目は、あそびばのロゴ（packages/pwa の `asobiba-logo.svg`。pwa の同期で `public/js/` に写る。ゲームごとに画像を持たない）で、文字は出さず、名前は aria-label・title で伝える。押せる大きさは 44px 以上（ロゴは 32px、周りの余白で 44px にする）。タイトル画面の上部バー（`<div class="title-bar">`。書き方は下の「要統一の決まり」の title-bar）の左に置く。バーは `position: fixed` で常に画面の上端に出るので、横持ちなど高さの低い画面でタイトルが画面より長くなっても、スクロールなしで見える（#75）。ホーム画面から開いたとき（`display-mode: standalone`・`fullscreen`）も隠さない。全画面のアプリには戻る手段がほかになく、隠すと一覧に戻れなくなる（#107・#112） | HTML と JS の `class="…portal-link…"` と `href="../"`。タイトル画面の中・上部バーの左にあるかと、見える位置かは見ない（見える位置は、下の手動の確認と、スマホ縦・横の確認で見る） |
| 9 | title | タイトル画面 | 画面の流れ | 必須 | 設定（人数・強さなど）を選んで始める画面がある | `id="screen-title"`（HTML と JS）。前からの旧名（`title-screen`・`screen-setup`・`topScreen`・`showTitle`）は認めない。**要統一** |
| 10 | help | 遊び方 | 画面の流れ | 必須 | 遊び方を、タイトル画面とプレイ中の両方から開ける。タイトルでは、上部バー右の `.title-tools` の先頭に置く | `id="open-help-title"` と `id="open-help-game"` の両方か、「遊び方」「ルール」を含む button・a が2つ以上（HTML と JS）。**要統一** |
| 11 | feedback | 要望・不具合の報告 | 画面の流れ | 必須 | タイトル画面とプレイ中の両方に、要望・不具合のページ（`/feedback/`。GitHub のアカウントなしで送れる。docs/feedback.md）を開くリンクがある（押すと、ゲームの上のダイアログで開く。docs/feedback.md）。`?game=<フォルダ名>` でゲームを伝える。mine-blocks のように JS から開く形もよい。タイトルでは、上部バー右の `.title-tools` の末尾に置く | HTML・JS に `../feedback/?game=<フォルダ名>` があり、タイトルの `.portal-link` と同じ画面（HTML なら section・main の中、JS で作るなら前後の近く）にも feedback のリンク（`feedback-link`・`id="topFeedback"`）がある。`.portal-link` がないゲームは、リンクがあればよい |
| 12 | home | タイトルへ戻る | 画面の流れ | 必須 | プレイ中からタイトル画面へ戻れる | `id="home…"`・aria-label の「ホーム」「タイトル」「メニュー」・「ホームに戻る」「タイトルへ」など。**要統一** |
| 13 | result | 結果と「もう一度」 | 画面の流れ | 推奨 | 終局で結果を出し、同じ設定で再戦できる | 「もう一度」「再戦」「新しい対局」などの文言 |
| 14 | resume | 続きから | 遊び | 必須 | 途中経過を保存し、タイトル画面から「続きから」で再開できる。保存があるときは「続きから」を主ボタンにして大きく先に置き、始めるボタンは控えめにする（CSS の resume-first。見た目だけで、id と押したときの動きは変えない）。人が動かした遊びかけがあるときの開始は、2回押しにする（packages/storage の guardStart） | 「続きから」の文言 |
| 15 | bgm | BGM と効果音 | 音 | 必須 | 共通の音のエンジンの写し（`js/sound/engine.js`・`engine.mjs`）と、ゲームの曲（`js/sound/bgm.js`）があり、`Sound.createPlayer` で鳴らす | `<公開>/js/sound/` の `engine.(m)js` と `bgm.js`、ゲームのコード（`js/sound/` の外）の `createPlayer(`。写しが元と同じかは check-games.mjs が見る |
| 16 | sound-toggle | 音の ON/OFF | 音 | 必須 | 画面に、BGM と効果音をまとめて ON/OFF する「サウンド」のボタンがあり、設定を保存する。タイトルでは、上部バー右の `.title-tools` の中（遊び方の次）に置く | `class="sound-toggle"`（HTML と JS。移す途中は前の `bgm-toggle` も認める）。独自の音（`js/sound.js`）のゲームは、「BGM」「効果音」の切り替え（`aria-pressed` など）。**要統一** |
| 17 | cpu | CPU 対戦 | 遊び | ゲームによる | 人が足りなくても CPU と遊べる | `js/` の下の `cpu*.js` の有無 |
| 18 | cpu-level | CPU の強さ | 遊び | 推奨 | タイトル画面で CPU の強さを選べる | `data-level`・`level-select`・「やさしい」「強さ」など。`cpu` が n/a なら n/a |
| 19 | seeded-rng | シード付きの乱数 | 遊び | 必須 | ロジック（ルール・状態の更新）は、シード付きの乱数だけを使う。シードは `createSeed()` で決める | ロジックのファイル（名前に ui・main・view・render・sound・online・storage・cpu などを含まないもの）に `Math.random` がない（乱数の部品の `random.js` とコメントは除く）。ファイルの名前で決めるので外れうる |
| 20 | cpu-rng | CPU の乱数も決定的 | 遊び | 推奨 | CPU の迷い（`rand = Math.random` の既定）にも、シード付きの乱数を渡す | `cpu*.js` に `= Math.random`・`Math.random()` がない（コメントは除く）。`cpu` が n/a なら n/a |
| 21 | replay | 記録と再現 | 遊び | 必須 | 操作を `applyCommand` に通して記録し、記録から同じ局面を再現できる | JS の `applyCommand`（か `dispatch(`）と `replay` |
| 22 | replay-test | 再現のテスト | 品質 | 必須 | 記録から同じ局面になることを、テストで確かめる | テストの `replay`・「再現」。`replay` が n/a なら n/a。**要統一** |
| 23 | log | 履歴 | 遊び | 推奨 | 何が起きたかを見られる（ログ・棋譜） | `id="log"`・`id="history"`・「履歴」「ログ」「棋譜」 |
| 24 | undo | 待った | 遊び | ゲームによる | 1手戻せる。隠れた情報や乱数で、戻すと有利になるゲームには当てはまらない | 「待った」「1手戻」・`undo(` |
| 25 | hint | アシスト | 遊び | 推奨 | おすすめの手・ヒントを出せる | ボタンの `id="hint"`（HTML と JS。katan の `class="assist-toggle"` も認める）と、CPU のファイル（`cpu*.js`）の `suggest` の export か `test/hint.test.js` の両方。CSS の `.hint` や「ヒント」の文言は数えない。**要統一** |
| 26 | debug-hook | 確かめる口 | 品質 | 推奨 | `window.__app` から状態を見られる（ヘッドレス Chrome での確認に使う） | JS の `window.__app` |
| 27 | game-definition | オンラインの定義 | オンライン | 推奨 | netplay-kit の「ゲームの定義」（`server/src/game-definition.js`）がある | ファイルの有無 |
| 28 | game-definition-test | 定義のテスト | オンライン | 推奨 | 定義を通して遊べることを、テストで確かめる | テストのファイル名か中身の `game-definition`。`game-definition` が n/a か、定義がなければ n/a |
| 29 | online | オンライン対戦 | オンライン | ゲームによる | 画面からオンライン対戦ができる（画面側の netplay-kit の写しとサーバーがある） | `<公開>/js/netplay/` と `server/src/game-definition.js` の両方（`scripts/portal/metadata.mjs` の `hasOnlinePlay`） |
| 30 | no-zoom | ズームの無効化 | スマホ | 必須 | ピンチやダブルタップで画面が拡大しない | viewport の `user-scalable=no` と、`gesturestart` の処理 |
| 31 | touch-css | タッチの CSS | スマホ | 必須 | `touch-action`・`overscroll-behavior`・`dvh` の高さ・`safe-area-inset` の余白を使う。viewport に `viewport-fit=cover` を書く（ないと `env(safe-area-inset-*)` が 0 になる）。ホーム画面から開くと、画面がステータスバーの下まで広がり、上端がぼかされることがある（#6）。上の帯のボタンも、ダイアログ（`max-height` から上下の inset を引き、`top`・`bottom` に inset を入れて、その間で中央に置く）も、inset の内側に置く | CSS と HTML に4つすべてがあるかと、viewport の `viewport-fit=cover`（当たる要素までは見ない） |
| 32 | reduced-motion | 動きを減らす | スマホ | 推奨 | `prefers-reduced-motion` のとき、動きを止める・減らす | CSS・JS の `prefers-reduced-motion` |
| 33 | rotate | 縦持ちで横のゲーム | スマホ | ゲームによる | 横向きのゲームを縦持ちのスマホで開いたとき、回して描くか、回転を促す | CSS の `orientation: portrait` か JS の `orientation.lock`。manifest が landscape でなければ n/a（今は landscape のゲームがなく、全ゲーム n/a。横が主なゲームは manifest が any で、縦の配置を `@media (orientation: portrait)` で出す） |
| 34 | tests | テスト | 品質 | 必須 | `npm test` が `vitest run` で、テストがある | package.json の `scripts.test` と `test/`・`tests/` のファイル |
| 35 | cpu-match | CPU 同士の対戦 | 品質 | 推奨 | CPU の強さを勝率で測るスクリプトがある | `scripts/cpu-match.mjs` がある。`cpu` が n/a なら n/a |
| 36 | readme | README の節 | 品質 | 推奨 | README に、遊び方（ルール）・CPU・開発の節がある | `## ` の見出しに「遊び方」「ルール」、「CPU」（`cpu` を宣言したゲームはいらない）、「開発」「テスト」「構成」のどれか。**要統一** |
| 37 | portal-meta | 入口のページの情報 | 情報 | 必須 | package.json の `portal`（原題・ジャンル・人数・遊ぶ時間・難しさ）がそろっている。遊ぶ時間 `minutes` は、このブラウザ版で1ゲーム（パズルは1問）を遊ぶ分数（`20` か `[20, 30]`。原作の箱の時間から、CPU の手番が速い分を短くする）。難しさ `weight` は 1〜5 の整数（BoardGameGeek の重さを 1.5・2.2・2.9・3.6 で区切って丸める。1・2 がかんたん、3 がふつう、4・5 がむずかしいとして絞り込む）。ジャンル「トランプ」「ボードゲーム以外」は自動で付く（portal.genres には書かない。「ボードゲーム以外」は、ジャンル「ボードゲーム」を持たないゲーム。一覧の絞り込みのボタンにはしない（検索の言い換えに使う）。「ボードゲーム」を2回押して除外する） | `scripts/portal/metadata.mjs` の errors がない（check-games.mjs でも落とす）。`minutes`・`weight` は、書き方の誤りは落とし、書いていないものは今は警告だけ（作りかけのゲームがそろったら落とす） |
| 38 | storage-prefix | 保存の名前 | 情報 | 必須 | localStorage のキーが「<頭>.<種類>」の形で、頭が1つ | `'<頭>.save'` などの文字列と `PREFIX = '<頭>.'` から頭を集め、1つか。localStorage を使わなければ n/a。ほかのゲームとの重なりは check-games.mjs が見る |
| 39 | names-match | 名前と色の一致 | 情報 | 推奨 | index.html の title・apple-mobile-web-app-title・theme-color が、manifest の name・short_name・theme_color とそろう | index.html と manifest を比べる（title は name と同じか short_name を含む） |
| 40 | effects | 効果音 | 音 | 推奨 | ゲームのできごとで、共通の効果音を鳴らす（`packages/sound/README.md` の「共通の効果音」の表と当て方の決まり） | JS に `.play('<共通の効果音の名前>')` がある。独自の音（`js/sound.js`）のゲームは、自前の効果音を認める |
| 41 | title-size | タイトル画面の寸法 | 画面の流れ | 必須 | タイトル画面の見出し・開始ボタン・上部バーの寸法が、決めた値にそろっている（値の表は [mobile-and-layout.md](mobile-and-layout.md) の「タイトル画面の寸法」）。`h1` に `data-title-size="l|m|s"` を付け、`scripts/standards/title-size.mjs` の CSS を、そのままの文面で置く（置き場所は `css/style.css` の末尾。puzzle-kit の写しを使うパズルは `css/theme.css`） | `data-title-size` の付いた `h1` がタイトル画面にあり、共通の CSS がある |
| 42 | escape-names | 名前のエスケープ | 品質 | 必須 | 参加者の名前（オンラインでは、ほかの人が決めた文字列）を HTML の文字列へ入れるときは、エスケープする（`escapeHtml`・`esc`）。`textContent` に入れるならそのままでよい | ゲームの JS の行ごとの検査（`scripts/standards/escape-names.mjs`）。タグのある行の `${…}` や `+` の連結に、`players[…].name`・`player.name`（`players` を扱う行は `x.name` も）か、それを入れた変数・アロー関数（30行以内）がそのまま入っていれば ✗ で、ファイルと行を出す。タグのない行に分けて組み立てた HTML などは見つけられない |

## 要統一の決まり

これから作るゲームと、直すゲームはこの書き方にそろえる。そろえ終えたら、判定（`scripts/standards.mjs`）を決まりの書き方だけに絞り、この節の「今認めている書き方」を消す。

| 項目 | そろえる書き方 | 今認めている書き方 |
|---|---|---|
| title | タイトル画面の要素は `id="screen-title"` | なし（全ゲーム直した。判定だけ、直しが終わっていないゲームのために今は旧名を通す） |
| title-bar | タイトル画面（`id="screen-title"`）の最初の子に `<div class="title-bar">`。左に一覧へのリンク（`a.portal-link`）、右に `<div class="title-tools">`（遊び方 `id="open-help-title"` → 音 `.sound-toggle` → 要望 `.feedback-link` の順）。下の行のアイコン列は置かない。バーは `position: fixed`（上 6px、左右 8px に `env(safe-area-inset-*)` を足す、高さ 44px）、背景は `rgba(0,0,0,.25)`、幅は中身にそろえる（640px まで中央、それより狭い画面は全幅）。`@media (max-height:700px)` では、タイトル画面が縦にスクロールできる（`overflow-y:auto`、`justify-content:safe center`）。CSS は、各ゲームの `css/style.css` の末尾に、見出しコメント `/* title-bar（タイトル画面の上部バー。全ゲーム共通の書き方） */` 付きで、全ゲーム同じ文面で置く（手本は `games/air-hockey/public/css/style.css` の末尾）。プレイ中の画面の上の帯とは別のもの | なし（判定はまだ見ない。見える位置は layout-check が見る） |
| help | 遊び方を開くボタンは、タイトル画面に `id="open-help-title"`、プレイ中に `id="open-help-game"`。遊び方の中身は `id="help"`。節は `h3` で分け、節の入れ物に `data-help-tabs` を付けてタブにする（[help-tabs.md](help-tabs.md)）。タイトルのボタンは、上部バーの `.title-tools` の先頭に置く | 「遊び方」「ルール」の button・a が2つ以上 |
| feedback | タイトルでは、右上のバー（`.title-tools`）の末尾（音の切り替えの次）に置く。プレイ中は、遊び方ボタンの直後に、`<a class="… feedback-link" href="../feedback/?game=<フォルダ名>" target="_blank" rel="noopener">` を置く | mine-blocks は2つのボタンから JS（`public/js/feedback.js`）で開く。panel-de-pon は `renderer.js` のメニューに書く |
| home | プレイ中からタイトルへ戻るボタンは `id="home"`（結果の画面からは `id="result-home"`） | aria-label の「ホーム」など |
| sound-toggle | 音の ON/OFF のボタンは `<button type="button" class="sound-toggle" aria-pressed="true">` で、押すと `toggleAll()`（タイトル画面は、上部バーの `.title-tools` の中（遊び方の次）に「サウンド」の文字、プレイ中はスピーカーのアイコンに `aria-label="サウンド"`。保存は `<頭>.sound`。`packages/sound/README.md` の「音の ON/OFF」） | なし（独自の音のゲームは、今はない） |
| pwa-test | `test/pwa.test.js` で `describePwa(公開するフォルダ, { css })` を呼ぶ。CSS の場所が `css/style.css` でなければ `css` で渡す | 同じ（自前の PWA のテストは認めない。`pending` は直すまでの印で、残っている間は ✗） |
| replay-test | 再現のテストは `describe('記録からの再現', …)` にまとめる | テストの中の `replay`・「再現」 |
| hint | ヒントのボタンは `id="hint"`。おすすめの手は、CPU のファイル（`cpu*.js`）から export する `suggest(…)` で選び、画面ではおすすめの手の要素に `class="recommended"` を付ける。テストは `test/hint.test.js` | katan の `class="assist-toggle"`（アシストの ON/OFF。`suggest` は `cpu-player.js`、テストは `test/assist.test.js`） |
| readme | 見出しは `## 遊び方`・`## CPU`・`## 開発`（任意で `## 決めたこと`・`## オンライン対戦`） | 「ルール」「遊ぶ」「テスト」「構成」「ファイルの構成」など |

## 表を作り直す

```bash
node scripts/standards.mjs                  # 表を _site/standards-status.md に作る（コミットしない。判定日は入れない。同じファイルなら同じ表になる）
node scripts/standards.mjs --check          # 必須の項目が欠けているゲームと、宣言の誤りを出す（あれば終了コード1）
node scripts/standards.mjs --check abalone  # ゲームを指定して確かめる
node --test scripts/standards.test.mjs      # 判定と宣言の読み方のテスト
```

表は生成物なので、コミットしない（上の説明のとおり）。ほかのスクリプトからは `checkRequired(gamesDir, games)`（必須の問題を1行ずつの文の配列で返す）と `evaluateGames(gamesDir, games)` を import して使える。

## 自動では確かめられないもの

人か、ブラウザでの確認が要る。標準の項目にはしていないが、ゲームを仕上げるときに見る。

- 一番小さいスマホ（縦持ちなら 390×664、横なら 844×390。`layout-check` の大きさ。[mobile-and-layout.md](mobile-and-layout.md) は、さらに小さい 375×667・667×375 でも見る）で、スクロールなしに収まり、文字が重ならない（`layout-check` で数値と画像は取れるが、通すかどうかの判断は人）
- 横向きのゲームを縦持ちで、縦向きのゲームを横で開いたときの見え方
- 遊び方の中身がルールとして正しく、足りていて、短く控えめな文体になっている
- CPU の強さの段階が、実際に強さの差になっている。段階は3つ（やさしい・ふつう・つよい。id は `easy`・`normal`・`strong`）にそろえ、保存された古い値や知らない値は `normalizeLevel` で3つのどれかに直す（既定は `normal`）
- 「続きから」で本当に同じ局面に戻る（リロード・タブの切り替え・オフライン）
- 音の音量・鳴るタイミング・最初の操作まで鳴らないこと・別のタブを見ている間は止まること
- タッチの操作（ダブルタップのズームが起きない、ドラッグとスクロールがぶつからない、押す場所が 44px 前後）
- 結果の画面と「もう一度」の流れ、終局で操作が止まること
- 一覧へのリンクがタイトル画面の上部バー（`.title-bar`）の左にあり、プレイ中の画面には出ない（プレイ中に誤って押されない）
- 一覧へのリンクが、スマホ縦（390×664・375×667）・スマホ横（844×390・667×375）のタイトル画面で、スクロールなしに見え、ほかのボタンと重ならない（上部バーは常に画面の上端に固定されている。高さの低い画面では、タイトル画面の中身がバーの下でスクロールできる）

## ビューの項目の検査

画面の js が読む `view.X` が、そのゲームのビューにあるかを `node scripts/view-keys.mjs` で調べる（CI の checks で毎回流す。ビューはオンライン対戦の定義で実際に作る）。自分の席の項目（`view.you`・`view.seat` など）がないのに読むと失敗する（勝敗の記録などが黙って逆になるため）。ほかの項目は一覧に出すだけ。古い版に備える読み方（`??`・`?.`・`||`・`=== undefined`）は対象外。

オンライン対戦で起きやすい誤りは `node scripts/online-check.mjs` で調べる（CI の checks で毎回流す。当たれば失敗）。(1) 再戦は同じ進行役で `onStart` が来るので、そこから始める関数が開いている窓（結果の窓）を閉じること。(2) ローカルの進行役（`game-controller.js`）にしかない関数は、`?.(` で呼ぶか、`isOnline` などで分けてから呼ぶこと。画面の js を読むだけの判定なので、問題のない書き方が当たったら、`scripts/online-check.mjs` の例外の表に理由を付けて足す。

## 任意：駒やカードの動き

駒やカードが動く・めくれるときのアニメーションは、共通の部品 `packages/motion` で入れる（Issue #4）。今は任意で、上の表の項目にはしていない。入れたゲームが増えたら、推奨の項目にする。

- 部品は `node packages/motion/scripts/sync.mjs <ゲーム>` で `js/motion/motion.js` に写し、`sw.js` の先読みに足す。写しが元と同じかは check-games.mjs が見る
- 動きの速さは選べない（設定は置かない。Issue #63）。OS の `prefers-reduced-motion: reduce` のときだけ、部品が動きを止める
- CPU の手番は `Motion.afterIdle` で予約し、動き終わってから打つ（人の手の動きを CPU の手が追い越さない・飛ばさない）
- 何を動かすか：駒の移動（FLIP）、手札から場・山札から手札（飛ばす）、めくるもの（裏返す）。強調の点滅だけのものは数えない
- 使い方と手順は `packages/motion/README.md`

## ブラウザでの画面の検査

`scripts/layout-check.mjs` は、ゲームをヘッドレス Chrome で開き、画面の崩れを数値で確かめる。上の標準の表（ファイルの文字列の検査）とは別で、表には入れない。判定は `scripts/layout-check-rules.mjs`（テストは `node --test scripts/layout-check.test.mjs`）。

**手元では小さく、CI では全部。** 画面を直したら、直したゲームだけを、ゲームの向きのスマホの大きさで流してから報告する（数秒で終わる）。push のたびに GitHub Actions（`.github/workflows/layout-check.yml`）が、全ゲームを3つの大きさで流す。CI は知らせるだけで、公開（pages.yml）は止めない。

```bash
node scripts/layout-check.mjs azul kingdomino              # 指定したゲームを、主に遊ぶ向きのスマホ（縦 390×664 か横 844×390。向きは layoutCheck.orientation）で
node scripts/layout-check.mjs azul --sizes all             # スマホ縦・スマホ横・PC（1280×800）で
node scripts/layout-check.mjs --sizes all                  # 全ゲーム（手元で約 2.5 分）
node scripts/layout-check.mjs azul --out /tmp/check        # 結果の置き場（省くと一時フォルダ）。results.md・results.json と、NG の画面の PNG
node scripts/layout-check.mjs --site _site --shard 1/4     # build-site.mjs で集めた _site/ を配り、4つに分けた1つ目だけ（CI）
node scripts/layout-check.mjs --report <フォルダ>           # 分けて流した results.json を集めて表を出す
```

NG があれば終了コード1。ゲームは本番と同じ `/<ゲーム>/` の形で配る（ポートは OS が選ぶ）。外への要求（Google Fonts など）は止め、代わりの字体で描く。動きを減らす設定（`prefers-reduced-motion`）にし、字体の読み込みと、ボタンの位置が動かなくなるのを待ってから測る。1つの組ごとに新しいブラウザのコンテキストで開くので、保存や service worker は混ざらない。

見るもの：

| 場面 | 確かめること | NG にする条件 |
|---|---|---|
| タイトル画面 | 横のはみ出し | ページの幅が画面の幅より広い |
| | 縦のスクロール | NG にしない（注意）。主要な要素がスクロールで届くかで判定する |
| | 主要な要素：一覧へのリンク（`.portal-link`。上部バーの左）・音の切り替え（`.sound-toggle`、前の `.bgm-toggle`）・開始（`#start`・`#start-button`・`#start-local`・`#start-cpu`、なければ「開始」「スタート」「はじめる」の文言）・遊び方（`#open-help-title`、なければ「遊び方」「ルール」の文言） | 見えない。画面の外にあり、スクロールでも届かない（`overflow: hidden` で切れている）。真ん中がほかの要素に覆われている。高さ 24px 未満（44px 未満は注意）。ほかの操作の要素（ボタン・リンク・入力）と 2px より大きく重なる |
| 開始のボタンを押したあと | タイトルのまま | 押した開始のボタンがまだ見えている |
| | 一覧へのリンク | 見えている |
| | BGM の切り替え | 見えず、閉じたダイアログ（katan の設定）の中にもない。開始の直後に出る、選ぶまで閉じないダイアログに覆われるのは注意 |
| | 横のはみ出し | ページの幅が画面の幅より広い |
| 通して | コンソールのエラー・読み込みの失敗 | 例外・`console.error`・同じサーバーへの 400 以上か失敗した要求 |
| 音 | 開始のボタン（最初の操作）を押したあと BGM が流れ、BGM の切り替えを押すと止まる | 共通の音のエンジンのプレイヤーがあるのに流れない・止まらない。プレイヤーがない（独自の音）ときは AudioContext が動いていれば OK、止まったかは n/a。切り替えに届かないときも n/a |

- 押す場所の高さは、24px（WCAG 2.2 の最小）未満を NG、44px（iOS の指針）未満を注意にした。今のゲームの多くが 30〜42px のアイコンのボタンで、それは作りとして認める
- 一覧へのリンクと BGM の切り替えは、タイトルとプレイ画面に1つずつ置くことが多い。押せるものが1つあれば、ダイアログの裏に隠れたほうは判定しない。重なりも、真ん中が手前に出ている要素とだけ比べる
- manifest の orientation が portrait のゲームのスマホ横と、landscape のゲームのスマホ縦は「参考」にし、NG に数えない（`--sizes all` のときだけ流れる）。manifest が any のゲームは、どの大きさも NG に数える。`--sizes phone` の向きだけ、`layoutCheck.orientation` で決まる
- 音は、読み込む前に `globalThis.Sound` への代入を捕まえて `createPlayer` を包み、プレイヤーの `position()`（流れている曲）を読む。ゲームのコードには何も足さなくてよい
- 結果の表には NG と参考の組だけを出す（注意は種類ごとの件数）。すべては results.json にある
- 画面上の大きさが 11px 未満の文字は、盤の SVG の中も含めて（SVG は `getScreenCTM` の倍率を掛ける）、別の節「小さい文字」にゲームごと1行（最小の大きさ・個数・例を3つまで）で出す。NG にも注意にも数えない。見えない要素は除き、`aria-hidden` の中の字（飾り）は分けて数える。canvas に描く字・CSS の `::before`・`::after`・`<use>` で写した字は測らない（`scripts/layout-measure.mjs`）

### 標準の id で見つからないゲームの手がかり

開始や BGM の切り替えが標準の id・文言で見つからないゲームだけ、package.json の最上位に `layoutCheck` を書く（`standards` の欄は決めた欄以外を誤りにするので分けた）。書ける欄は次の7つで、ほかの欄は検査で NG になる。

```json
"layoutCheck": {
  "start": ".start-button[data-mode=\"solo\"]",
  "bgmToggle": ".setting label:has(input[name=\"bgm\"])"
}
```

- `start`：開始のボタンの CSS セレクタ。タイトル画面がない（開いてすぐ遊ぶ）ゲームは `null` にし、開始のあとの検査と音を n/a にする
- `help`：遊び方のボタンの CSS セレクタ
- `bgmToggle`：BGM の切り替えの CSS セレクタ。独自の音（`bgm` を宣言で n/a にしたゲーム）は、これを書かないと BGM の切り替えを確かめない
- `result`：結果の表示の CSS セレクタ（下の「終局の画面の検査」だけが使う）
- `endSpectate`：`true` なら、終局の画面の検査は全員 CPU の保存を開く（席が CPU かどうかで乱数の進み方が変わり、人の席を作ると記録を再現できないゲーム。katan）
- `ownBgm`：`true` なら、遊んでいる間の曲を自分で鳴らすゲーム（beat-tap）や、音を聞き取るために曲を止めるゲーム（light-order）として、AudioContext が動いているかだけを確かめる
- `portalOpen`：一覧へのリンクが遊び方などのダイアログの中にあるとき、開くボタンの CSS セレクタ
- `orientation`：主に遊ぶ向き（`"portrait"` か `"landscape"`）。省くと、manifest が portrait・landscape ならその向き、any なら縦。既定の phone の大きさ（縦 390×664・横 844×390）が、これで決まる。横が主なゲームは `"landscape"` と書く

`orientation` 以外の手がかりを今書いているのは3本：mine-blocks（開始）・panel-de-pon（開始と、タイトル画面のラジオボタンのサウンドの切り替え）・golf-solitaire。`start: null` と `portalOpen` を使うゲームは、今はない。

## 終局の画面の検査

`scripts/end-check.mjs` は、対局を終局まで進めて、例外・`console.error`・読み込みの失敗がなく、結果の窓か結果の表示が見えることを確かめる。判定は `scripts/end-check-rules.mjs`（テストは `scripts/end-check.test.mjs`）。CI は `.github/workflows/end-check.yml`（知らせるだけ。NG は実行の Summary と注記に出る）。手で流すときは `gh workflow run end-check.yml -f games="go chess"`（ほかのブランチは `--ref <ブランチ>` を足す）。

進め方は、ゲームごとの手書きなし：

1. 画面で開始を押し、「続きから」の保存（`commands` の配列を持つもの）を読む
2. node で進行役（`public/js/game-controller.js`）を仮の時計で回し、全部の席を CPU にして終局まで打たせる
3. 人の席の最後の操作の直後で記録を切り、画面の保存に入れて「続きから」で開く。残りは CPU が打ち、対局の途中から終局する

同じ流れの中で、**保存があるときのタイトル画面**も見る（開始の直後の保存を残したまま開き直す）。大きさは、ゲームの向きのスマホ（390×664 か 844×390）と一番小さいスマホ（375×548 か 667×375）。横のはみ出し、「続きから」と開始のボタンが見えて届き、覆われず重ならないこと、保存がないときには出ない縦のはみ出しがないことを確かめる。成果物 `end-check-results` の `titles.html` に、小さい方の大きさの画像を NG を先にして並べる。

局の区切りなどで人の操作を待つ画面は、「次へ」「結果」の文言のボタンを押して進める。画面の CPU が手元と違う手を打って人の番で止まったら、そこから打たせ直して、残りがいちばん短い切り方で開き直す。

1人用のパズル（packages/puzzle-kit を使う44本。進行役がなく、`js/session.js` と `js/puzzles/` を持つ）は、node でヒントを当て続けて解き、最後の入力の手前で切った保存を「続きから」で開いて、最後の入力だけを `window.__app.onInput` で画面に入れる。

上の作りでない1人用でも、`window.__app` に残り leave 手のところまで進める口（`debugSolve(leave)` か `debugFill(leave)`。両方あれば `debugFill`）があれば確かめる。解き手（`js/solver.js`）があるゲームは、保存の番号（`number` か `seed`）を 1 から順に node で試して解ける配りにし、「続きから」→ 1手残しまで進める → 開き直して「続きから」→ 残りを打つ。1人用の1本の上限は 45 秒。\n\n確かめられないゲームは、理由と一緒に「対象外」に出す（失敗にしない）：進行役がなく上の作りでもない1人用、開始の直後に保存がない、node で終局まで打たせられない、など。上限は、1本 90 秒・3000 手。結果の表示が決まった id（`#result`・`#result-dialog`・`#overlay` など）でないゲームは、`package.json` の `layoutCheck.result` にセレクタを書く。

対局の途中と終局の画面の見た目は、`gh workflow run play-shots.yml -f games="go chess"` で撮る（手で流すときだけ。`scripts/play-shots.mjs`）。`games` に `portal` と書くと、入口のページ（`build-site.mjs` の出力）を 360×640（開いた直後・一覧・細かい分類・「?」・検索・設定）と 1280×800（一覧）で撮り、札の名前の切れ・重なり、11px 未満の字、画面の外のボタンを同じ表に出す（手元では `node scripts/play-shots.mjs portal --site _site --out shots`）。CPU だけで進めた記録の 50%・90% のあたり、50% で `#hint` を押した直後（知らせが盤に重なるか、画面の外に出るかも測る）、結果の画面を 375×548（横向きのゲームは 667×375）で撮り、横のはみ出し・画面の外のボタン・文字の重なり・上の帯の文字の崩れを `results.md` に出す。帯の崩れは、帯（`header`・`.bar`・`.topbar`・`#topbar`）の文字が画面の上か帯の親の枠から上下にはみ出すものと、帯と番の表示（`#status`・`.status`・`.turn-info` など）の文字が左右で切れるもの（クラスや id が `name`・`nm` の名前の欄は、わざと縮むので除く）、帯の文字がほかのボタンに乗るもの、絵だけのボタンのうち、ほかより2割以上細くつぶれたもの。文字の重なりは、文字の範囲が縦横とも3px以上重なる組を1画面3件まで知らせる（親子・同じ文の中・svg の中・不透明な札や窓の下に隠れた所は除く）。対局の進行役（`js/game-controller.js`）がないパズルやソリティアなどは、始めた画面と、上の帯の時計・点数・手数を長くした画面を撮り、帯の高さが変わらないかを見る。記録から途中の局面を作れないゲームは、始めた画面と、その少しあとの画面を撮る。はじめの設定が1人用のゲームは、`BEFORE_START` に、CPU と遊ぶ設定にするボタンを書く。成果物 `play-shots` は7日で消える。
