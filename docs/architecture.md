# 設計（コードの構成と共通の決まり）

ゲームのコードをどう分け、共通の部品をどう配るか、新しいゲームをどう足すかをまとめる。ゲームが備えるべき項目の一覧は [standards.md](standards.md)、オンライン対戦は [online.md](online.md)、スマホと画面の崩れは [mobile-and-layout.md](mobile-and-layout.md)、確かめ方は [testing.md](testing.md) にある。ここでは重ねて書かない。

## 全体の構成

web-games（GitHub では asobiba）は、ブラウザで遊ぶゲームを `games/` に並べた npm workspaces のモノレポ（ゲームの一覧・本数は `games/` を見る。標準の達成状況の表は `node scripts/standards.mjs` で作る）。

| 場所 | 中身 |
|---|---|
| `games/<名前>/` | ゲーム1本。`public/`（公開するファイル）・`test/`・`server/`（オンライン対戦があれば）・`scripts/`・`package.json` |
| `packages/` | 共通の部品。`netplay-kit`・`sound`・`motion`・`random`・`cpu-level`・`storage`・`pwa`・`help-tabs`・`clock`・`review-kit`・`ui-parts`・`puzzle-kit`・`solo-race-kit`・`shell-kit`・`line-kit`・`controller-kit`・`test-kit` |
| `scripts/` | 公開・検査の道具（`build-site.mjs`・`check-games.mjs`・`standards.mjs`・`layout-check.mjs`・`online-e2e.mjs` など）と、入口のページの JS（`scripts/portal/`） |
| `server/` | オンライン対戦と記録などのサーバー（AWS SAM）。全ゲームで1つ |
| `_site/` | 公開するファイルの集め先。`scripts/build-site.mjs` が作る生成物で、Git の管理には入れない |
| `docs/` | 開発の文書 |
| `.github/workflows/` | CI（[testing.md](testing.md)） |

- 画面は素の HTML / CSS / JavaScript（ES Modules）で、フレームワークもビルドもない。`python3 -m http.server --directory public` だけで動く
- テストは Vitest（Node 22）。サーバーは esbuild で束ねる（`scripts/build-server.mjs`）
- 入口のページ（`_site/index.html`）は、各ゲームの manifest と `package.json` の `portal` から作る。検索と絞り込みの JS は `scripts/portal/`
  - 人数・遊ぶ時間・難しさは、2つの摘みのシークバーで範囲を選ぶ（既定は全体＝絞らない）。人数は 1〜6（6 は「6人以上」）、時間と難しさは、全ゲームを短い順・かんたんな順に並べた順位（`scripts/portal/rank.json` の細かい値で並べる）の範囲。URL は `?players=2-4&time=0-35&weight=0-99`（古い `time=1`・`weight=easy`・`players=3`・`easy=1` も範囲に読み替える）。「初心者向け」は、時間と難しさをそれぞれいちばん短い・かんたんな段階の順位の範囲にするショートカット
  - ジャンルは、押すたびに 含める → 除外 → 解除。「ボードゲーム以外」のボタンはない（古い `genre=ボードゲーム以外` は「ボードゲームを除外」に読み替える）
  - 検索は、変わった遊び方の名前（`portal.variants`。任意。12文字まで。強さ・人数・持ち時間・盤の大きさだけの違いは入れない）にも当たる（「霧」「霧のチェス」）。当たった遊び方は、ゲームの札に「遊び方：霧」と出す。遊び方を足したら、ここに名前を足す
  - 「新しいゲーム ◯本」のお知らせ（`scripts/portal/news.js`）は、前に見たときより後の追加日（`added.json`）のゲームを出す。初めて開いた人には出さず、閉じると次に増えるまで出さない
  - 「おまかせ」は、いま表示されているゲーム（絞り込んでいれば、その中）から9本を出し、出ているときにもう一度押すと閉じる。「おまかせで1本」は、その中から1本を選ぶ（「もう一度」で引き直す）
  - 「途中のゲーム」は、端末の保存を読むだけで、最近遊んだ順に並べる（`scripts/portal/recent.js`）。書き換えも削除もしない
  - 別の呼び名（「オセロ」「ナンプレ」など）は `scripts/portal/search-aliases.js` に足す
  - 「最近遊んだゲーム」の印は、ゲームの側（`packages/pwa` の `pwa.js`）が、タイトル画面から始めたときに端末の `portal.recent` へ書く。一覧でゲームを開いただけでは付けない
- 例外として、mine-blocks だけは ES Modules ではなく、`<script>` の順読みとグローバルの構成（古い作り）

### ゲームのフォルダ（azul の例）

```
games/azul/
  package.json            test・portal・dependencies（netplay-kit）
  vitest.config.js        ../../vitest.base.js（testTimeout: 60000）を import して export する
  *.lock.json             共通部品の写しの記録（下の「共通部品の写し」）
  public/
    index.html・manifest.webmanifest・sw.js・アイコン一式・css/style.css
    js/
      game.js             ルールと状態（DOM に触れない）
      game-view.js        ビュー（その席から見てよい情報）
      cpu-player.js       CPU とヒント（suggest）
      game-controller.js  ローカル対戦のコントローラー
      main.js             画面（scene の切り替え・描画・入力）
      online-config.js    オンラインの接続先（GAME だけ。配備先の URL は直下の online-url.js に1か所）
      music.js            音の組み込み
      netplay/ sound/ motion/ help-tabs/  共通部品の写し
  server/src/             game-definition.js（前からの7本だけ、個別デプロイ用の handler.js も残る）
  test/                   game・cpu・hint・online・pwa など
```

## ロジックと画面の分け方

- ルールと状態は `game.js` に集め、DOM・音・演出を知らない。同じ `game.js` を、ブラウザ・サーバー（オンライン対戦）・Vitest がそのまま使う
- 操作の入口は `applyCommand(seat, command)` の1つ。受け付けたら `true`、断ったら `false` にして理由を `lastError` に入れる
- ロジックが起きたことを知らせるときは、`events` や `logs` の配列に積む。描画と音の側が拾う。演出の状態はロジックに持たせず、描画の側が計算する
- ビュー（`game-view.js` の `createGameView(game, seat)`）は、その席から見てよい情報だけの JSON。相手の手札や山札の並びは枚数だけを入れる。画面はビューだけを見て描く
- コントローラーは `getView()`・`send(command)` の形にそろえる。ローカル対戦は `game-controller.js`、オンライン対戦は netplay-kit の `OnlineGameController`（`isOnline: true`）。画面はどちらで遊んでいるかを意識しない
- 画面の状態は `scene`（`title`・`game` など）を1か所で持ち、切り替えは `showScene(scene)` を通す。「前の画面を隠す → 新しい状態を描く → 見せる」の順にする
- 手触りを決める数値（待ち時間、枚数、速さ）は定数にまとめる
- 描画は、動き続けるゲームは Canvas 2D、カードやボードは DOM + CSS、形のあるピースを置くものは DOM + SVG が多い

### 動かす要素の描き方

- 動かすものは1つの要素（1つの SVG など）で描く。マスごとの div を `transform` で動かすと、つなぎ目に細い線が出る
- 1ピクセル未満の位置になる動きは避ける。`animation-fill-mode: both` は終わったあとも別の層で描かれるので、`backwards` を使う
- 同じ見た目は、描き方を1つにまとめる（盤面・置き場・結果で別々に描くと、一部の画面だけずれる）
- 駒やカードの移動・飛ばす動き・裏返しは `packages/motion` を使う。CPU の手番は `Motion.afterIdle` で予約し、動き終わってから打つ

## 乱数と記録の再現

- ルールの乱数は、`packages/random` の `createRandom(seed)`（mulberry32）と `shuffle` を使う。`Math.random` は `createSeed()` でシードを決めるときだけ（標準の `seeded-rng`）
- 計算式（mulberry32）は変えない。変えると、保存した途中経過と記録が再現できなくなる
- 対局は「設定＋操作の記録」から作り直すので、規則・山札の中身・点の数え方を直すと、遊びかけの対局が開けなくなるか、黙って違う局面になる。直すときは、新しい対局の `options` に決まりの版（`rules: 2`）を入れ、版のない記録は前の決まりのまま最後まで遊べるようにする（everdell・viticulture・scythe など）。合法手・ヒント・CPU・得点の計算も版を見る。直す前の版で終局まで進めた記録を読み直し、最後の点と順位まで同じことを確かめる（途中の局面だけの比べでは、得点の違いを見落とす）。公開中の保存が開けるかは `scripts/save-samples.mjs` で確かめる（[testing.md](testing.md)）
- **演出の乱数は、ルールの乱数と分ける。** 演出が乱数を消費すると、同じシードでも違う展開になる
- **CPU の判断に、ルールの乱数を使わない。** CPU の手は記録に残らないので、消費すると再現がずれる。迷いが要るときは、ゲームの状態（シード・手数・席）から作ったシード付きの別の乱数を使う（azul の `cpuRandom`）
- 受け付けた操作だけを `commands` に記録し、`Game.replay(players, options, commands)` で同じ状態を作り直す。CPU も人と同じ入口を通すので、CPU の手も記録される
- **断る操作は状態を変えない。** 判定をすべて終えてから状態を変える。破ると、断った操作の途中の変更が再現で消えて、記録がずれる
- 「続きから」は、操作のたびに `{ seed, players, commands }` を localStorage に保存し、`replay` で戻す。決着したら消す
- オンライン対戦では、サーバーが配るシードで全員が同じ局面を作る。サーバーは参加者・シード・操作の記録だけを保存して、操作のたびに `replay` する（[online.md](online.md)）
- リアルタイムのゲーム（panel-de-pon）は、記録の再現を当てはめない（`standards.skip` で宣言する）。固定ステップ（`FRAME_MS`）で進め、1回の描画で進めるフレーム数に上限を付ける
- タイマーは残り秒数を減らす方式にしない。締切の時刻を持ち、表示だけを一定間隔で更新する。オンラインでは時刻の基準をサーバーにする

## CPU（強さ3段階）

- CPU は DOM に依存しない関数にする（`cpu-player.js`）。画面からは、一定の間隔（azul は `CPU_STEP_DELAY_MS` = 650ms）で1手ずつ `applyCommand` する
- 強さは3段階にそろえる。id は `easy`・`normal`・`strong`（画面の名前は「やさしい・ふつう・つよい」）。`CPU_STYLES` に段階ごとの設定、`CPU_LEVELS` に一覧、`normalizeLevel(id)` に読み替えを置く。保存された古い値や知らない値は `normal` にする
  - `CPU_LEVELS` と `normalizeLevel` は、`packages/cpu-level` の写し（`public/js/cpu-levels.js`）を使う。ゲームの `cpu-player.js` は `export const normalizeLevel = createNormalizeLevel();` と書く（旧い id の読み替え表がゲームで違うときだけ `{ aliases }`、3つ以外の id を持つときは `{ extraIds }` を渡す）。同じ関数を各ゲームに書かない
  - 例（azul）：`easy` は1割だけふつうの手を選び、あとは打てる手からでたらめに選ぶ。`normal` は見落としと見積もりのぶれを入れる。`strong` は見落としなし
  - `easy` は、ほぼ打てる手からのでたらめにする（自分の勝ちが1手で決まるときは取る、のような、外すと不自然な手は除いてよい。例：connect-four）。ふつうの手を選ぶのは1〜2割（azul 10%・cassino 15%・alquerque 20%）に抑える。選ぶ手は必ず打てる手で、止まらない。乱数は、上の「乱数と記録の再現」のとおり、ゲームの状態から作ったシード付きのもの（`Math.random` は使わない）
  - **ヒントは、選んだ CPU の強さに依存させない。** `suggest` は、強さを引数に取らず、固定の強さで出す（azul は `normal`、alquerque・cassino は `strong`）。「やさしい」の CPU と遊んでいても、ヒントが弱くならない
  - 協力ゲームの難易度（見習い・標準・熟練・伝説、入門・英雄など）は、ゲームのルールの設定（水位・伝染カードの枚数・嵐の目盛りなど）で、CPU の強さの3段階とは別。段階の名前を「やさしい・ふつう・つよい」にそろえない
  - `strong` は、`normal` に勝率で明確に勝ち越す（目安は 6 割以上。`cpu-match` で測る）。テストは、`normalizeLevel` が古い id を読み替えることと、小さな試合をシード固定で回して `easy` < `normal` < `strong` になることを、決定的・短時間で確かめる（時計は使わない）
- 想定していない場面でも必ず進める。選べる手がなければ最小の答えで答え、手が進まなかったら合法手の先頭などの代わりの手を試す。それでも同じ局面で3回進まなければ、次を予約せずに止め、「ホームに戻る」を促す知らせを出す（`game-controller.js` の `stallGuard`。`packages/cpu-level` の `createStallGuard` を使う。人の操作・待った・始め直しで数え直す）
- 終わらない試合を検出する：CPU の手数に上限を付け、CPU だけの試合を多数のシードで回す
- **強さは勝率で測る。** `scripts/cpu-match.mjs`（npm `cpu-match`）で、強さどうしを何百試合も対戦させる
- 先読みする CPU は、見えない情報（相手の手札・山札）を混ぜ直してから手を試し、のぞきをしない。打ち切りは時間ではなく試す数で決める（pokemon-card-game の `SIM_BUDGET`）。時間で切ると、端末の速さで手が変わり、テストで再現できない
- オンラインで抜けた人の席は、CPU が引き継ぐ（[online.md](online.md)）

### 協力（ふたりで CPU と。gomoku・connect-four・reversi）

- 盤の上の色（側）は2つのまま、席を3つにする（0・1 が人、2 が相手の CPU）。options.coop が真のときだけで、対戦の記録・ビューの形は変わらない
- current・winner・持ち時間は側で、操作と記録（commands）は席で数える。次に打つ席は turnSeat()（置くたびに 0 と 1 が交代）
- オンラインは、部屋を人2人のままにして、相手の CPU は部屋の席にせず、定義の create でゲームに足す。記録は { coop: true, won } で、ふたりに同じ結果が付く。部品（netplay-kit）は変えていない

## ヒント（suggest）

- おすすめの手は、CPU の判断と同じ関数から出す。`cpu-player.js` が `suggest(game, seat)` を export し、自分の番でなければ `null`。ヒントと CPU の判断がずれず、「ヒントの手だけを打っても最後まで進む」をテストで確かめられる
- コントローラーの `hint()` が `suggest` を呼ぶ（手は打たず、記録にも入れない）。画面は `id="hint"` のボタンで出し、おすすめの要素に `class="recommended"` を付ける。テストは `test/hint.test.js`
- 隠れた情報を使わない判断なら、ビューに入れても漏れない
- オンラインでは、`OnlineGameController` の `hint()` が `null` を返し、ヒントのボタンを隠す。サーバーがビューにヒントを入れて配るなら、オンラインでも出せる（katan の作り）
- 初心者向けの説明は、手だけでなく「目標 → 必要なもの → だからこうする」の流れで出す。説明の文は、ビューから作る DOM 非依存の関数にする（katan の `coach.js`）。出来事の演出は、ビューの差分から推測せず、ゲームが記録したイベントの番号つきの列から再生する（`animator.js`）
- 出来事（`events`）に盤面の写しを持たせるゲームは、オンラインで対戦の途中（`view` の `since` が正）は新しい16件ほどだけを送る（手本は rummy の `game-view.js` の `RECENT_EVENTS`）。全部送ると、1手ごとに100KBを超える。`since` が 0 か null のときは全部返す。つなぎ直しと観戦も `since` が正（`joinMark`）で来るので、オンラインの画面が頼れるのは直近の分だけになる。1手で起きる出来事の数を測って、件数はその倍以上にする。終局の窓などで古い出来事を使うゲームは、その種類だけ残す
- アシストは ON/OFF を付け、初めは ON、設定は localStorage に保存する（オンラインでも各自の設定で、相手には影響しない）。★はボタンと盤面の場所の両方に付け、説明の「だから」と同じ手にする
- 狭い列に長い文を置かない（横画面の右の列では、1行は全角15字ほどまで）。★が背景に溶けないよう、縁や光を付ける。クラス名は既存のものとぶつけない
- テスト：全員がおすすめの手だけを打って最後まで進むこと、操作する番でない人に出さないこと、説明の文（部品を文字列にして比べる）、イベントの記録と秘密が漏れないこと（katan の `test/assist.test.js`・`coach.test.js`・`events.test.js`）

## 共通部品の写し

ゲームはビルドせずに配るので、画面で動く共通部品は、各ゲームに写しを置く。元は `packages/<部品>/`、ゲームの `<部品>.lock.json` に版と写しの sha256 を記録する。

| 部品 | 中身 | 写しの置き場所 |
|---|---|---|
| netplay-kit | オンライン対戦（画面側） | `public/js/netplay/`（`netplay-client.js`・`.mjs`・`netplay-lobby.js`・`user-stats.js`） |
| sound | BGM と効果音のエンジン | `public/js/sound/`（`engine.js`・`engine.mjs`・`effects.js`）。曲 `bgm.js` はゲームが持つ |
| motion | 動きの部品 | `public/js/motion/motion.js` |
| random | シード付きの乱数 | `public/js/random.js` |
| cpu-level | CPU の強さの id と読み替え（`CPU_LEVELS`・`createNormalizeLevel`） | `public/js/cpu-levels.js` |
| storage | localStorage の安全な読み書き（`loadJson`・`saveJson`・`loadText`・`saveText`・`removeItem`。使えない・壊れているときも落ちない） | `public/js/safe-storage.js`（`storage.lock.json`） |
| pwa | service worker の本体と手伝い | `public/js/`（`sw-core.js`・`pwa.js`・`pwa.mjs`） |
| help-tabs | 遊び方のタブ | `public/js/help-tabs/help-tabs.js`（[help-tabs.md](help-tabs.md)） |
| ui-parts | くわしい設定の見出し（`more-settings.js`）・前の番のまとめ（`round-recap.js`）・分かれ目の手（`turning-points.js`）・札が飛ぶ動き（`animator.js`）・CPU を裏で読む（`cpu-thread.js`）・はじめての1局の案内（`first-steps.js`）・大きな地図の拡大（`map-zoom.js`）・当たりや失敗の振動（`vibrate.js`）・画面の読み上げ（`announce.js`）・CPU を裏で動かす Web Worker（`cpu-worker.js`）・描き直しの差を動かす（`anim.js`）・駒の動き（`piece-motion.js`）・操作の記録と再現の土台（`record.js`）・目隠しの遊び方（`blind.js`）・棋譜のコピー（`record-copy.js`）・引き分けの申し出と投了（`draw-offer.js`・`draw-offer-ui.js`）。持っているゲームだけに配る（[README](../packages/ui-parts/README.md)） | `public/js/`（`ui-parts.lock.json`） |
| clock | 対局時計（chess・shogi・go・gomoku） | `public/js/clock.js` |
| puzzle-kit | 論理パズルの画面・早解き・CPU。種類は `records`（手数などの追加の記録欄）・`stages`（ステージ選択）を足せる（使わないゲームは変わらない。[README](../packages/puzzle-kit/README.md)） | `client/` を `public/` に写す（`npm run sw` で先読みの一覧を作り直す） |
| review-kit | 終局のあとに手順を見返す（[README](../packages/review-kit/README.md)） | `public/js/review-kit.js` |
| shell-kit | 時間で進む・1人で遊ぶゲームの、画面の流れの土台（タイトル・一時停止・結果。[README](../packages/shell-kit/README.md)） | `public/js/shell.js`（`shell-kit.lock.json`） |
| line-kit | 並べる盤のゲームの、読み・進行・CPU（[README](../packages/line-kit/README.md)） | `public/js/`（`engine.js`・`game.js`・`cpu-player.js`。`line-kit.lock.json`） |
| controller-kit | ローカル対戦の進行役（[README](../packages/controller-kit/README.md)） | `public/js/`（`duel-game-controller.js` か `table-game-controller.js`。`controller-kit.lock.json`） |
| solo-race-kit | ひとり用ゲームのオンライン対戦（同じ盤で競う。[online-solo-race.md](online-solo-race.md)） | `public/js/solo-race/` |

- 同期は `node packages/<部品>/scripts/sync.mjs <ゲーム>`。確かめは `sync.mjs check <ゲーム>`（手で直されていたら終了コード 1）。`check --all` は、lock を持つゲームをすべて確かめる（netplay-kit だけは、ゲームを `games/<ゲーム>` の形で渡す。画面側だけを写すので、初めての同期は `--client-only`。確かめるのは手で直されていないことで、版が古いのは知らせるだけ）。pwa・clock・puzzle-kit・solo-race-kit は、使うゲームだけが写しを持つ
- **写しは直さない。** 直すときは `packages/<部品>/` で直してテストし、全ゲームに同期する。写しの先頭に、元と版を書いた1行が付く
- **元の変更と、全ゲームへの写し直しは、同じ流れでコミットする。** 元だけを先に入れると、CI の写しの確認が落ちる。ゲームを編集している最中のゲームには、写し直さない（同じファイルがぶつかる）
- 写しを足したら、`sw.js` の `PRECACHE` に写しのファイルを足す（標準の `sw`。`node packages/pwa/tools/precache.mjs games/<ゲーム>` で作り直せる。食い違いは check-games.mjs が見る）。`const CACHE` の名前は変えない
- CI は、写しを持つ全部品（`sound`・`motion`・`help-tabs`・`clock`・`random`・`cpu-level`・`storage`・`pwa`・`review-kit`・`ui-parts`・`puzzle-kit`・`netplay-kit`・`solo-race-kit`・`shell-kit`・`line-kit`・`controller-kit`）の写しを、`check-games.mjs` の1つのループで確かめる（部品の一覧は `COPIED_PARTS` の1か所。部品を足したらそこに足す）。部品を変えて写し直すと `games/` が変わるので、写しを持つゲームのテストも流れる
- netplay-kit のサーバー側は写さない。ゲームの `package.json` の `dependencies` に `"netplay-kit": "*"` を書き、`netplay-kit/server/*.js` として import する（esbuild でまとめる）。`test-kit`（`describePwa`・`testOnline`）も workspace の import で使い、写さない

## 新しいゲームを足す手順

1. **手本を選ぶ。** 近い型のゲーム（手番制のカード・ボード・リアルタイム・パズル）のフォルダを手本にして `games/<名前>/` を作る。フォルダ名は、保存の名前の頭・音のライブラリ名・オンラインの `?game=` に、そのまま使う。論理パズルは puzzle-kit の README の「種類をゲームにする」に従う
   - 手本は、最近足したゲームにする。古いゲームの `sw.js`・service worker の登録・保存の書き方は、今の共通部品の形（`sw.js` は設定だけ・pwa の `registerServiceWorker`・storage の `createSaveSlot`）になっていないことがある
   - **コピーした直後に、手本の名前を全部直す。** `package.json` の `name`（フォルダ名と同じにする）、`sw.js` の `const CACHE` の接頭辞、保存の名前の接頭辞（`STORAGE_PREFIX`・`SAVE_KEY` など）、manifest の `name`・`short_name`、README、`portal` の定義、パズルなら `puzzles/<名前>/` のフォルダ名と import のパス。手本の名前が残ると、`name` の重複で全ゲームの `npm -w` が止まり、キャッシュ・保存の名前が手本と重なる。直したら `node scripts/check-games.mjs` を流して、自分のゲームの指摘がないことを確かめる
2. **`package.json`。** `name`・`private`・`type: module`・`scripts.test`（`vitest run`）・`dependencies`（netplay-kit）・`portal`（`original`・`genres`・`minutes`・`weight`、必要なら `players`・`aliases`）。当てはまらない標準の項目は `standards.skip` に理由付きで宣言する
3. **公開するファイル。** `public/` に `index.html`（viewport・theme-color・アイコン）・`manifest.webmanifest`・`sw.js`・アイコン6種・`css/style.css`。タイトル画面・遊び方・ホーム・要望のリンクなどは [standards.md](standards.md) の表に従う
4. **共通部品を同期する。** sound・motion・random・pwa・help-tabs・storage・cpu-level（CPU と対戦するとき）と、オンライン対戦があれば netplay-kit（`--client-only`）。`sw.js` の `PRECACHE` に写しを足す
5. **ロジックとテスト。** `game.js`・`game-view.js`・`cpu-player.js`・`game-controller.js` を分け、`test/` に、ルール・CPU・記録からの再現・ヒント（`hint.test.js`）・`pwa.test.js`（`describePwa`）を置く。`vitest.config.js` は `../../vitest.base.js` を import する（`testTimeout` は 60000）
6. **オンライン対戦（あれば）。** `server/src/game-definition.js`（`handler.js` は書かない。まとめたサーバーが game-definition.js を直接読む）、`public/js/online-config.js`（`GAME` と `createServerUrlGetter(GAME)` だけの3行。ほかのゲームのファイルを写す）、`test/online.test.js`（`testOnline`）。[online.md](online.md) に従う
7. **標準と検査を通す。** 次を、どれも終了コード 0 にする（詳しくは [testing.md](testing.md)）

   ```bash
   npm install                                   # 直下で。新しい workspace を結ぶ
   npm test -w games/<名前>
   node scripts/standards.mjs --check <名前>
   node scripts/check-games.mjs
   node scripts/layout-check.mjs <名前>
   ```

   - 取り込みの前に `node scripts/integrate-game.mjs <名前>…` を流すと、まとめて整う（`npm install` は別に流す）。`package.json` の `name` をフォルダ名に揃え、`online-config.js` が今の形（`GAME` だけ）か確かめ、`package-lock.json` を作り直す（git にまだファイルのない作りかけのゲームの分は、今回渡さなければ lock から外す）。何も渡さないと使い方を出して終わる
   - 音を足したら、`node packages/sound/tools/lint-songs.mjs --games <名前>` と、`packages/sound` の `test/songs.test.js` の両方を通す（和声の検査。曲を直したら流し直す）
   - ジャンル「トランプ」を付けるゲーム（標準の52枚で遊ぶもの）は、`package.json` の `portal.playingCards` を `true` にする（`portal.genres` には書かない）

8. **登録。** 一覧のページと公開に、ゲームの一覧への登録はいらない（トランプの印は上の `portal.playingCards`）。`scripts/build-site.mjs` が `games/*/package.json` のあるフォルダをすべて拾う。main にコミットすると、`pages.yml` が公開する（標準の達成状況の表は、その Job summary に出る）。オンライン対戦は、サーバーの配備のあと、リポジトリ直下の `online-url.js`（全ゲームで1か所）に接続先を書く（空のあいだは、公開したページに「オンラインで遊ぶ」が出ない）
   - 一覧の「時間」「難しさ」の並びのために、`scripts/portal/rank.json` に `"<名前>": { "difficulty": 0〜1未満（同じ weight の中の順）, "minutes": 分 }` を足す（載っていないと `portal.test.mjs` が落ちる）
9. **追加日（「新着順」の並び）。** コミットしたあとに `node scripts/portal/update-added.mjs` を流し、`scripts/portal/added.json`（ゲーム名 → 追加日）に足してコミットする。追加日は、`games/<名前>/package.json` を最初にコミットした日（git の履歴から求める）。データにない新しいゲームは、一覧に出るが、「新着順」の最後になる（`build-site.mjs` が、追加日のないゲームを警告する）。「新着」の印は付けない（#128 でやめた）。ビルドは git を呼ばず、このファイルだけを読む（CI は浅い clone のため）。全部求め直すときは `--all`（浅い clone では流せない）

## ゲーム固有の設計メモ

多くのゲームに当てはまる型だけを挙げる。細部は、近い型のゲームのコードを読む。

- **カードの効果の進め方（dominion）：** 効果は「手順の列」で進め、選択待ち（`promptSelect`・`promptChoose`・`promptConfirm`）で止まる。先頭に積む `runNext` は、呼んだ順と実行の順が逆になるので、続けたい処理は1回の呼び出しにまとめる。誘発する効果は選択を直接出さず、必ず列に積む（選択待ちが同時に2つ出て片方が消えるため）
- **選択に id を付ける。** 画面は、答えた選択の id を覚え、返事が来るまで同じ選択を出し直さない（オンラインの二重回答を防ぐ）。返事待ちの間も、前のビューを描いたままにする
- **「前の相手の番に〜した」の条件を、「最後に〜した番」の1つだけで持たない。** 別の出来事で上書きされ、条件が外れる。相手の番の出来事だけを別に記録するか、番ごとの一覧を持つ
- **保存：** 設定・名前・オンラインの参加情報を localStorage に保存する。読み書きは `try` / `catch` で包み、使えない環境でも遊べるようにする。キーは「`<頭>.<種類>`」の形で、頭はゲームごとに1つ（同じオリジンを共有するので、標準の `storage-prefix` と `check-games.mjs` が重なりを見る）。選択肢を廃止したら、古い保存値を移す処理を入れる
- **大量のデータを扱うゲーム（pokemon-card-game）：** 外部のデータから作ったファイルは手で直さず、誤りは直しの表に書いて、生成のたびに当てる。生成したあとに怪しいものを数え上げて確かめる。ID の付け方を変えたら、古い ID の読み替えの表（`LEGACY_IDS`）を置く。カードのデータとデッキの検証は、画面とサーバーで同じファイルを使う
- **問題を自動で作るゲーム（パズル）：** 問題の質（別解がある、易しすぎる）は、スクリプトで大量に生成して割合を測り、生成のルールを詰める
- **文字の表示：** プレイヤー名・ログ・選択肢など、外から来た文字や組み立てた文字を `innerHTML` に入れるときは、エスケープする。オンラインでは、相手が付けた名前がそのまま入る

## 画面とことばの指針

見た目・押しやすさ・文言・色覚への配慮は、[mobile-and-layout.md](mobile-and-layout.md) の「見た目と文言の指針」にまとめた。

## そのまま持ち込まないこと

- 記録の再現は、ターン制で操作が少ないから成り立つ。リアルタイムには当てはめない
- 手触りの数値（入れ替えのフレーム数、CPU の購入リストなど）は、そのゲーム専用
- 「同じ問題のリトライは不要」は、答えを知ってしまうパズルの話。アクションやスコアアタックでは、リトライは必須

## やらないと決めたこと

コードレビュー（2026-12-10）で、直すと害が大きいと判断したもの。蒸し返さないための記録。

- **写し方式（sync.mjs）をビルド・バンドルに変えること**：設計の意図は「ビルドなし・`python3 -m http.server` だけで動く」。写しは約86万行の重複だが、ゲームが1本ずつ独立して動き、ゲーム単位で戻せ、lock の sha256 で手直しも検出できる。ビルド化すると PWA の先読み・オフライン・Pages のパス・sw の作り直しに波及する。弱いのは「検査が不揃い」と「sync.mjs 自体の写し」だけなので、その2つを直す
- **各ゲームの game.js・main.js の基底化**：中身はゲームごとに違う。共通化は、純粋な小さい関数までにする
- **standards の項目の削減**：必須22項目の検査が、品質を揃えている
- **server/template.yaml の分割・Lambda 構成の変更**：リソース名の形が cfn-deploy ロールの許可に縛られ、DynamoDB テーブルの置き換えはデータが消えるリスクがある
- **肥大したファイルのまとめての分割**（2026-12-18 に決めた）：`packages/netplay-kit/server/room-service.js`（1クラスに部屋・席・CPU 引き継ぎ・時間切れ・記録が混在）、`client/netplay-lobby.js`、`scripts/layout-check.mjs` など。オンライン対戦は全ゲームに影響し、リスクが中〜高に対して、得るものが小さい。分割は、その箇所を直す必要があるときに、挙動を変えずに、netplay-kit の既存テストを網にして、少しずつ行う
- **コードレビュー（2026-12-18）の「害のない不揃い」**：読んで確かめたが、今の害がなく、直すと利用者の保存やキャッシュが消えるか、見返りが小さいので直さない
    - 止まらない `setInterval`（トランプのソリティアなど17本の `updateInfo` と ricochet-robots）と、止めない `requestAnimationFrame`（billiards・panel-de-pon。終局・離脱で呼び直さない作り）：画面は1ページに1つで、ページごと消えるので漏れない
    - `confirm()`（pokemon-ierukana・wordle）：自前のダイアログへの置き換えは、動きに影響しないので急がない
    - sw のキャッシュ名が `<フォルダ名>-v1` でない10本（cant-stop=`cantstop-v1` など）と、保存キーの接頭辞がフォルダ名と違う14本（mine-blocks=`mineBlocks`、terraforming-mars=`tm` など）：名前を変えると利用者のキャッシュ・保存が消える。`check-games` が重なりを見ているので衝突はない
