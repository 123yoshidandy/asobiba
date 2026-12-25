# テストと確かめ方

ゲームを足したり直したりしたら、変えた範囲を小さく確かめ、公開のあとに CI で全体を確かめる。流す道具と、結果の読み方をまとめる。標準の項目の定義は [standards.md](standards.md)、画面の崩れの見方は [mobile-and-layout.md](mobile-and-layout.md)、オンライン対戦は [online.md](online.md)。

## 道具の一覧

| 道具 | 何を確かめるか | 流し方（web-games の直下） |
|---|---|---|
| ゲームのテスト | ルール・CPU・記録からの再現・ヒント・PWA・オンライン | `npm test -w games/<名前>` |
| 名前を挙げたゲームのテスト | 同上を、数本まとめて（1本ずつ流して、失敗を最後に集める） | `npm run test:game -- <名前>...`、全部は `npm run test:all` |
| 直下のスクリプトのテスト | 一覧のページ・標準の判定・画面の検査の判定・サーバーの束ね方など | `node --test "scripts/**/*.test.mjs"` |
| 標準の確認 | 必須の項目が欠けていないか、宣言の誤り | `node scripts/standards.mjs --check <名前>`（省くと全ゲーム）。表の作り直しは `node scripts/standards.mjs` |
| ゲームをまたぐ確認 | キャッシュ・保存の名前が重ならない、写しが元と同じ（netplay-kit は手直しがないかだけ）、入口の情報がそろう、標準の必須 | `node scripts/check-games.mjs`（`--skip-standards` で標準を省く） |
| import の確認 | 画面（`public/` の HTML から届くファイル）・`game-definition.js`・テストの import の行き先があり、import した名前が相手の export にある | `node scripts/check-imports.mjs [ゲーム…]` |
| 共通部品の写しの確認 | 手で直されていないか、元と同じか（netplay-kit は手直しだけを見て、版が古いだけなら通す。上の `check-games.mjs` が全部品を見る。部品ごとに見るなら） | `node packages/<部品>/scripts/sync.mjs check --all`（[architecture.md](architecture.md)） |
| 画面の検査 | はみ出し・主要なボタン・開始・BGM・エラー | `node scripts/layout-check.mjs <名前>`（[mobile-and-layout.md](mobile-and-layout.md)） |
| WebKit の検査 | iPhone の Safari に近い環境で、タイトルと遊び始め（はみ出し・画面の外のボタン・エラー・読み込み） | Actions だけ。`gh workflow run webkit-check.yml`（しぼるなら `-f games="hex go"`） |
| オンラインの通し試験 | 2人分の画面で、部屋・開始・数手・再読み込み・退出 | `node scripts/online-e2e.mjs <名前> --moves 6 --shots <フォルダ>`。Actions で流すなら `gh workflow run online-e2e.yml -f games="hex go"`（画面の PNG は成果物） |
| CPU の強さの測定 | 強さどうしの勝率、止まらず終わるか、速さ | `npm run cpu-match -w games/<名前>`（古い書き方は `sim`・`bench:cpu`）。Actions で流すなら `gh workflow run cpu-match.yml -f game=dama -f runs="60 strong normal 4; 60 normal easy 4"`（`runs` は引数で、`;` で区切ると並べて流す。結果は実行のサマリー） |
| 公開物の組み立て | `_site/` ができ、先読みのファイルがそろう | `node scripts/build-site.mjs` |

**コミットの前に、テストの終了コードを見る。** `npm test | grep ...` のようにパイプを挟むと、失敗が見えなくなる。`standards.mjs` は複数のゲームを並べて渡せるが、`sync.mjs` に渡せるゲームは1本だけ（複数を並べるとエラーで止まる）。何本も流すときは、`for` で1本ずつ流して終了コードを見る（`--all` があるものはそれを使う）。

**プッシュの前に、まっさらな clone でも通ることを確かめる。** 手元には、コミットしていないファイルや、ほかで入れた `node_modules` があり、CI（まっさらな clone）でだけ落ちることがある（コミットし忘れ、lock に載っていない workspace など）。`git archive HEAD | tar -x -C <別の空きフォルダ>` でコミット済みの中身だけを出し、そこで `npm ci` → `node scripts/check-games.mjs` → 各部品の `sync.mjs check --all` → `node --test "scripts/**/*.test.mjs"` → `node scripts/build-site.mjs` を流す。確かめとプッシュは、別のコマンドにする（確かめが落ちたとき、続けてプッシュしない）。新しい `packages/*` やゲームを足したときは、先に `npm install --package-lock-only` で `package-lock.json` に載せる（載っていないと `npm ci` が落ちる）。

## ゲームのテスト（Vitest）

- 場所は `games/<名前>/test/`。設定は `vitest.config.js`。リポジトリ直下の `vitest.base.js`（`testTimeout: 60000`。先読みの重いテストが CI で時間切れにならないように）を import して export するだけの2行にする（`import base from '../../vitest.base.js'; export default base;`）。ゲーム固有の設定が要るときだけ、自分で `defineConfig` を書く
- 盤面や手札を、短い記法やテスト用の関数から作る道具を `test/helpers.js` に用意する。状態を直接書き換えて、見たい場面を作る
- **シードは必ず固定する。** 固定しないテストは、まれに失敗する
- 確かめておくこと：
  - 同じシードなら同じ盤面・同じ展開になる
  - 操作の記録から、同じ結果を再現できる（`describe('記録からの再現', …)` にまとめる。標準の `replay-test`）
  - 断った操作で、状態が変わらない
  - ビューに、隠すべき情報（相手の手札、山札の並び、シード）が入らない
  - CPU だけの試合が、人数とシードを変えても最後まで進む
  - ヒントの手だけを打っても、最後まで進む（`test/hint.test.js`）
- 機能（拡張など）を足すたびに、足した部分のテスト、CPU どうしの試合が最後まで進むか、足したもの全部を使った試合で全部が使われるか、記録の再現、の4つを確かめる
- ランダムな操作で長く回して不変条件（ブロックが重ならない、範囲を出ない）を調べるファズも役に立つ
- 共通の検査は `packages/test-kit`：
  - `describePwa(publicDir)`：manifest・先読み・アイコンの大きさ・HTML のリンク（標準の `pwa-test`。`test/pwa.test.js`）
  - `testOnline({ definition, suggest })`：オンライン対戦の通し（`test/online.test.js`。[online.md](online.md)）
  - `describeResume({ Controller, loadSaved, definition })`：「続きから」の配線（`test/resume.test.js`）。操作のたびに保存する・読み込むと同じ局面と強さに戻る・決着で消える・壊れた保存や再現できない保存を出さない。`peekSaved: peekSavedGame` を渡すと、タイトルで使う再生しない読み方（形が合えば返し、読めなかったあとは出さない）も見る。人の手は定義の CPU に選ばせるので、ふつうは上の3つを渡すだけでよい。違うゲームは `setup`・`seat`・`move`・`act`・`level` で伝える（`packages/test-kit/resume.js` の先頭）
  - `describeUndo({ Controller, definition })`：「待った」の配線（`test/undo.test.js`）。自分の直前の手の前に戻る（そのあとの CPU の手もまとめて）・保存も戻る・決着のあとでも戻せる。待ったは、隠れた情報や乱数のないゲームだけに入れる
  - `describeHint({ makeGame, suggest, step })`：おすすめの手だけで最後まで進む・状態を変えない・番でなければ出さない（`test/hint.test.js`。欄は `packages/test-kit/hint.js` の先頭）
  - パズルは puzzle-kit の `testPuzzleType`・`testReplay`・`testRace`
- 共通の部品（`packages/<部品>`）を変えたら、それを使う全ゲームのテストを流す。CI は `scripts/changed-games.mjs` で選ぶ

## 標準と、ゲームをまたぐ確認

- `standards.mjs --check` は、必須の項目の欠けと宣言の誤りを1行ずつ出し、あれば終了コード 1。判定はファイルの文字列を見るだけなので、誤ることがある（誤りは判定か宣言を直す）
- 標準の達成状況の表は生成物で、コミットしない。見たいときは `node scripts/standards.mjs`（`_site/standards-status.md`）。公開（pages.yml）の Job summary にも出る
- `check-games.mjs` は、service worker のキャッシュの名前と localStorage の名前の頭がゲームどうしで重ならないこと、ほかのゲームのキャッシュを消さないこと、入口の情報（人数・原題・ジャンル）、共通の部品（lock を持つ全部品）の写しが元と同じこと（netplay-kit は手で直されていないことだけ）、標準の必須の項目を見る

## ヘッドレス Chrome での画面の確かめ

ロジックのテストが全部通っても、見た目の違和感（記号が一瞬消える、前の盤面が見える、文字が重なる）は捕まらない。画面を変えたら、画像と数値の両方で確かめる。

- 道具は `packages/netplay-kit/tools/chrome.mjs`（依存なし。Node 22 標準の WebSocket で DevTools Protocol を直接使う）。`launchChrome({ port })`・`openPage`・`eval`・`waitFor`・`shot`・`createChecklist`。確認用のスクリプトはリポジトリに入れず、作業用の場所に置く
- 画面の大きさ：縦 375×667（バーが出た状態で約 375×548）・390×664、横 667×375・844×390、PC 1280×800。`Emulation.setDeviceMetricsOverride` で指定する（`--window-size` は幅が合わないことがある）。スマホの表示では、中身が画面より大きいと縮小表示になり `innerWidth` も広がるので、指定した大きさと比べる
- **画像は必ず見る。** 全項目が OK でも、文字の重なり・小ささ・スクロール位置・絵とゲームの食い違いは、画像でしか分からない
- **数値でも確かめる。** はみ出し（`scrollHeight - clientHeight === 0`・`scrollWidth <= clientWidth`）、ボタンが画面内にあり他の要素と重ならないか（`getBoundingClientRect`）、要素の数、止まるべきときに止まるか。`pageerror` と `console.error` が 0 件であること。結果は OK / NG の一覧で出す
- 状況は遊んで再現せず、内部から作る：ページの中で `import('./js/game.js')` して状態を書き換える、ゲームの関数を直接呼ぶ。`window.__app`（標準の `debug-hook`）から状態を見る
- ランダムな状態のまま撮ると、思わぬ画面が重なる。localStorage でシードや設定を固定する。アニメーションの途中は暗く・小さく写るので、少し待って撮る
- pointer のイベントで受けているボタンは `click()` で押せない。画面のコントローラーに直接送る。ドラッグのような本物の入力が要る操作は、`Input.dispatchMouseEvent` で送る
- 外部の読み込み：Google Fonts が詰まって、読み込みが終わらないことがある。`localhost` 以外を `Network.setBlockedURLs` で止めて、代わりの字体で確かめる。Service Worker が入ったあとは `Network.setBypassServiceWorker` も併せる
- 落とし穴：
  - 古い JS をキャッシュして、直したのに直っていないように見える → `Network.setCacheDisabled`
  - 古いスクリーンショットを最新と見間違える → ファイルの日時を確かめるか、毎回名前を変える
  - 文言で判定する確認スクリプトは、文言を変えると動かなくなる → id や data 属性で判定する
  - ヘッドレスでも音は鳴る → `launchChrome` は既定で `--mute-audio`（音を確かめるときだけ `{ mute: false }`）
  - 検証用の Chrome は、作業用のプロファイルで起動し、`try` / `finally` で必ず閉じる。終わったら `pgrep -fl 'user-data-dir=.*<作業用の名前>'` で残りを確かめる。「ポートが使用中」と出たら、別のポートへ逃げる前に、残った Chrome を確かめる
  - macOS には `timeout` コマンドがない

### ポート

- 既定のポートを決め打ちしない。起動する前に `lsof -nP -iTCP:<port> -sTCP:LISTEN` で空きを確かめる。画面の配信・テスト用サーバー（既定 8787）・Chrome のデバッグ（既定 9333）は、環境変数か引数で変えられる
- 8080 は、手元で遊ぶときに使うので、検証では避ける
- 自分が起動したサーバーと Chrome は、終わったら止める（`kill $(lsof -t -nP -iTCP:<port> -sTCP:LISTEN)`）

## layout-check と online-e2e

- layout-check は、直したゲームだけを、ゲームの向きのスマホの大きさで流す（数秒）。全ゲームを3つの大きさで流すのは CI。小さいスマホ（360×640）とタブレット縦（768×1024）は、`gh workflow run layout-check.yml -f sizes=extra` で流す。押す場所の大きさと文字の濃さの差は、`-f sizes=phone -f measure=true` で測る（`measures.md` に表が出る。失敗には数えない。`scripts/layout-measure.mjs`）。結果の見方は [mobile-and-layout.md](mobile-and-layout.md)
- CI では Chrome の起動が間に合わず「Chrome が起動しませんでした」で落ちることがあったため（#99）、layout-check は起動の失敗を3回までやり直す。ワークフローは、ラッパーに `--disable-dev-shm-usage --disable-gpu` を付け、字体のキャッシュと Chrome の空起動を先に済ませる
- online-e2e は、空いているポートで手元のサーバーと画面の配信を立て、ヘッドレス Chrome の2ページ（`localhost` と `127.0.0.1`。参加情報が混ざらない）で、部屋の作成・一覧からの参加・開始・数手・再読み込みで同じ席・退出・ページのエラーなしを確かめて、全部止める。`--finish` を付けると終局まで打ち、記録（[user-stats.md](user-stats.md)）に両方の結果が入ったかも見る。NG があれば終了コード 1
- 3人以上・続けて2局・切断と CPU への引き継ぎ・戻ったときの知らせ・全角12文字の名前は、`node scripts/online-e2e-scenes.mjs <名前>` で通す（Actions の online-e2e なら `-f scenes=true`）
  - 観戦できるゲーム（定義の `maxSpectators` と `spectatorView`。今は third-force）では、もう1つの画面が観戦で入り、盤が出る・手が進むと進む・席だけの秘密が出ない・操作が断られる・終局の結果が出る、も確かめる（判定は `scripts/online-e2e-spectate-rules.mjs`）。観戦の入口の画面はまだどのゲームにもないので、試験は接続の部品（`net.spectate`）から入る
  - 今の人数では始められないゲーム（定義の `canStart`）は、人数の設定があれば合わせ、合わせられなければ2人で通す
- `scripts/webkit-check.mjs` は、全ゲームのタイトルと遊び始めの画面を、Playwright の WebKit で iPhone の大きさ（縦 390×664、横のゲームは 844×390）で開く。Safari だけで崩れるのを見つけるためで、押す場所の大きさ・重なり・音は layout-check が見る。Playwright は依存に足さず、`webkit-check.yml` の中で入れる（版はワークフローの `PLAYWRIGHT_VERSION`）。週1回と手動で流れ、公開は止めない。失敗した画面の PNG と表は成果物に残る。実機の Safari とは同じでないので、実機だけの不具合は残りうる
- 全ゲームの通し試験は、週に1回 `online-e2e-weekly.yml` が組に分けて流す。失敗したゲームは、ジョブのまとめに出る
- 自動対局（`node scripts/auto-play.mjs [ゲーム…] --seed <種>`）は、サーバーの定義の CPU に全席を打たせ、止まる・例外が出る・保存から戻すとずれる対局を見つける。`auto-play.yml` が毎日、日付を種にして全ゲームを流す。失敗の行に、やり直すコマンドが出る
- `--room` を付けると、CPU を混ぜたオンラインの部屋を通す（`scripts/auto-play-room.mjs`）。最少と最多の人数、人1人（始めるのに2人いるゲームは途中で1人が抜ける）と人2人、設定は既定と1つずつ替えたもの。人の席は `online.test.js` が渡している `suggest`・`pick` で打つ。CI では `auto-play.yml` を手で流すときに `room` を選ぶ
- 独自のロビーを持つ mine-blocks・panel-de-pon・wordle は、`node scripts/online-e2e-custom.mjs [ゲーム…]` で通す（作成・参加・決着・記録・再戦・読み込み直し・退出）。Actions の online-e2e は、ゲーム名で自動で使い分ける
- 手で遊ぶときは `npm run dev:online`（全ゲームのテスト用サーバー）に、`?server=ws://localhost:<ポート>` でつなぐ。手元のサーバーではメッセージがほぼ同時に届くが、AWS では時間差があるので、届く順番に頼る画面は本番でも確かめる

## 手で流す、全ゲームの品質の検査

どれも手で流すだけで、公開は止めない。`-f games="hex go"` でゲームを指定できる。結果は実行のサマリーと成果物に出る。

- **CPU の強さの段の差**（`gh workflow run cpu-strength.yml`。`scripts/cpu-strength.mjs`）：「つよい対ふつう」「ふつう対やさしい」の勝率（引き分けは半分）と、95% の幅、局数を1つの表にする。2人に直して 55%・60% に満たないものと、逆転を上に出す。40局に満たなければ「局数が足りない」（`-f seconds=90` で、1組の時間の上限を延ばす）。対局は各ゲームの `cpu-match.mjs` の `runMatches`（引数に `a`・`b` か `profiles`・`levels`）を使い、論理パズルは CPU の解く時間で比べる。`runMatches` のないもの・席ごとに強さを指定できないもの（協力など）は対象外
- **古い保存が開けるか**（`gh workflow run save-samples.yml`。`scripts/save-samples.mjs`）：`scripts/fixtures/save-samples.json.gz` の見本を今のコードで開き、1手進める。見本のないゲームの分は、`-f make=true` で作って成果物をコミットする（手元なら `node scripts/save-samples.mjs --make`）。作り直すと古い形を確かめられなくなるので、見本は上書きしない。保存の形を変えたときは `--add <名前>` で足す。見るのはサーバーの定義の `persist`・`restore` で、端末だけの保存の形（論理パズルや早解きの1人遊び）は対象外
- **続けて遊んで重くならないか**（`gh workflow run long-play.yml`。`scripts/long-play.mjs`）：画面を開いたまま、終局の手前からの対局を10回続け、ごみ集めのあとのメモリ・DOM の数・イベントの受け取り・待っているタイマーの増え方を出す。進行役（`game-controller.js`）のないゲームは対象外

## CI の流れ

どれも main へのプッシュで動く。**テストと画面の検査が失敗しても、公開は止まらない**（個人用のリポジトリなので、CI は知らせるだけ）。

| ワークフロー | 役割 | 所要時間の目安 |
|---|---|---|
| Test（`test.yml`） | 3つの仕事に分かれる。`checks`：ゲームをまたぐ確認・標準の必須・直下のスクリプトのテスト・共通部品の写しの確認（部品の一覧は `scripts/check-games.mjs`。puzzle-kit・netplay-kit も含む）。`plan`：流すゲームと共通の部品を選び、重さ（実測の秒数）の合計200秒ごとに1つ、最大12の仕事に分ける。`test`：分けた仕事を並列で流す。プルリクエストでも動く。同じブランチの古い実行は取りやめる | 変更の範囲による。新しいゲームの追加だけなら数分。共通の部品（音のエンジン・netplay-kit など）を変えて全部を流すときは、12分割の並列で、一番長い仕事が5分前後の見込み（分ける前は約40分） |
| Layout Check（`layout-check.yml`） | `_site/` を集め、全ゲームを3つの大きさで、4つに分けて画面の検査。結果の表をジョブの概要に出し、失敗した画面の PNG を artifact に残す | 約3〜4分（上限 15分） |
| Pages（`pages.yml`） | `check-games.mjs --skip-standards` のあと `_site/` を集め、GitHub Pages に載せる。キャッシュや保存の名前が重なるなど、サイトが壊れる問題があれば止める | 約1分 |
| Deploy Server（`deploy-server.yml`） | `server/`・netplay-kit のサーバー側・`games/*/server/`・ゲームのロジック・デプロイの前に流すテスト（`game-definition`・`online`）が変わったときだけ、サーバーを `sam deploy`。デプロイ用のロールの Secret がないあいだは飛ばす。同時に2つは動かさない | 約4〜6分 |

そのほか、`feedback-to-issues.yml`（日本時間の 8時と20時に、要望・不具合を Issue にする。GitHub の都合で間引かれることがある。[feedback.md](feedback.md)）と、`deck-search.yml`（毎週、ポケモンカードゲームのデッキ探索）がある。

- Test の `plan` は、同じブランチで最後に成功した実行のコミットと比べて（失敗した実行は比べる元にしない。失敗したゲームが、次の push で触れられないまま緑に戻らないように）、流すものを選ぶ（`scripts/changed-games.mjs`）。共通の部品を変えると、それを依存に書くか、テストで import（部品の名前でも相対パスでも）しているもの、写しを持つゲームも流れる（選ばれた部品を使うものも、たどって流す）。直下の `package.json`・`vitest.base.js` が変わったら全部、直下の `server/` が変わったら、それをテストで import しているゲーム、`package-lock.json` はワークスペース以外の依存が変わったときだけ全部（新しいゲームの登録だけなら流さない）。直下の `scripts/` の変更は、ゲームのテストを流さない（`checks` の中のスクリプトのテストで見る）。比べる元がないときは全部流す
- 流すものが多いときの仕事の分け方は `scripts/test-shards.mjs`（`scripts/test-weights.json` の実測の秒数で、重いものから順に一番軽い仕事へ入れる。重さのないもの（3秒未満）は5秒として数える。表は `node scripts/make-test-weights.mjs --write <ログのフォルダ>` で取り直す。全ゲームに近い Test の実行の、test ジョブのログ（`gh api repos/<owner>/<repo>/actions/jobs/<jobId>/logs`）を集めて渡すと、ゲームごとの時間（`##[group]` から `##[endgroup]` まで）の中央値で作り直す。新しい重いゲームが増えたら取り直す。古くても結果は変わらず、仕事の時間が少し偏るだけ）。Deploy Server の「ゲーム定義のテスト」は、ゲームごとに `npm test` を起こさず、直下の `scripts/vitest.games.config.js`（各ゲームの設定をプロジェクトとして読む）で、変わったゲームを `--project` に並べて、1回の vitest で流す。その実行は、`plan` のジョブが「比べる元」と範囲を1回だけ決め、build とは別の `test-games` のジョブ（最大4つ。ゲーム10本ごとに1つで、1〜10本なら1つ）が `vitest --shard=i/n` で分けて、build と並列に流す。deploy は `needs: [check, build, test-games]`。依存を入れる build・test-games には `id-token` を付けず、deploy は `npm ci` をしない
- 失敗したら、Actions のログと、Layout Check の artifact（PNG）を見る。直したあと、手元で同じ道具を、そのゲームだけ流して確かめる
- 公開の確認は、プッシュのあと Pages の完了を待ってから、`https://123yoshidandy.github.io/asobiba/<名前>/` を開く
