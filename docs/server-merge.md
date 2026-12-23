# オンライン対戦のサーバー（全ゲームで1つ）

オンライン対戦のサーバーは、全ゲームで1つのスタック `web-games-online`（東京リージョン）にまとめてある。はじめは、前からの7本（dominion・katan・lucky-numbers・mine-blocks・panel-de-pon・pokemon-card-game・wordle）がゲームごとに別の AWS のスタックを持っていて、それをこの形に切り替えた。この文書は、今の仕組み・手で流すコマンド・元のスタックの片付けを書く。

## 今の形

- テーブル・Lambda・WebSocket の API（ステージ `prod`）は1つずつ。利用者ごとの記録・要望・共有図鑑のテーブルと HTTP API も同じスタックにある（[user-stats.md](user-stats.md)・[feedback.md](feedback.md)・[shared-dex.md](shared-dex.md)）
- **ゲームは、つなぐときの URL で選ぶ**：`wss://<API>.execute-api.ap-northeast-1.amazonaws.com/prod?game=dominion`
  - `$connect` で `game` を確かめ（知らない名前なら 400 で断る）、接続ごとに「どのゲームか」を記録する。このゲームは、部屋を作るときの既定として使う（部屋に入ったあとは、部屋の `gameName` が正。下の「部屋をゲームに縛らない設計」）
  - 部屋のキーは `ROOM#部屋番号` で全ゲーム共通
- 画面側の接続先は、リポジトリ直下の `online-url.js` の1か所だけに書いてある。`?game=<名前>` は netplay-kit の `resolveOnlineServerUrl`（`netplay-lobby.js`）が付ける。接続先が空のあいだは、公開したページで「オンラインで遊ぶ」を出さず、ゲーム一覧の「オンライン」の印も付かない（`scripts/portal/metadata.mjs` の `hasDeployedOnline`）
- サーバーの部屋の処理は `packages/netplay-kit/server/` を import する（写しは持たない）。画面側の `js/netplay/` は写し
- pokemon-card-game の共有デッキ（`SHARED_DECK#`）は同じテーブルに置く。共有デッキの操作だけを、部屋の処理の前に `games/pokemon-card-game/server/src/shared-decks-handler.js` へ渡す

ほかの選び方と、選ばなかった理由:

- 部屋を作るメッセージ（`create`）に `game` を足す：画面側の netplay の写し7つと、join・listRooms・再接続の全部に手が入る。接続で決めれば、それより後の処理は今のまま
- ゲームごとにステージを分ける（`/dominion` など）：Lambda で `requestContext.stage` を見るだけで済むが、ステージの数に上限（既定で1つの API に10）があり、オンライン対戦を足すたびにステージが増える

## ファイルと役割

### 各ゲーム（`games/<g>/server/src/`）

オンライン対戦のあるゲームは `game-definition.js` を置く。前からの7本には、個別デプロイ用の `handler.js`（`createHandler(game, { keyPrefix: '<g>' })`）・`server/template.yaml`・`samconfig.toml`・`package.json` の `deploy:server` も残っている（下の「元のスタックの片付け」）。

### 直下の `server/`

```
server/
  src/handler.js    … netplay-kit の createRouter に、ゲームの定義を読み込む関数を渡す
  template.yaml     … スタック web-games-online の全部の定義
  samconfig.toml
```

- `server/src/handler.js`

  ```js
  import { createRouter } from 'netplay-kit/server/router.js';

  // ゲームの一覧は書かない。esbuild は、この形の import() を games/*/server/src/game-definition.js の全部としてまとめる
  const router = createRouter({
      loadGame: (name) => import(`../../games/${name}/server/src/game-definition.js`)
  });
  ```

  - オンライン対戦を入れたゲーム（`server/src/game-definition.js` があるゲーム）は、ビルドし直すだけで加わる
  - ビルドしたあとで、`server/dist/` にゲームごとの chunk ができていることを確かめる（esbuild が import() の形をまとめられないと、実行時に読み込みで失敗し、そのゲームの接続が 400 になる）

- `server/samconfig.toml`

  ```toml
  version = 0.1

  [default.deploy.parameters]
  stack_name = "web-games-online"
  region = "ap-northeast-1"
  capabilities = "CAPABILITY_IAM"
  resolve_s3 = true
  s3_prefix = "web-games-online"
  confirm_changeset = true
  parameter_overrides = "AppName=web-games ThrottlingRateLimit=100 ThrottlingBurstLimit=200"
  ```

  - ステージの上限は全ゲームの合計になるので、いちばん多い panel-de-pon（毎秒50・瞬間100）の倍にしておく。1人あたりの上限は、今までどおり各ゲームの定義（`messagesPerSecond`）と RateLimiter が受け持つ
- `template.yaml`：もとは netplay-kit の `template/template.yaml` の写しで、今は別物（記録・要望・共有図鑑などを足した。冒頭のコメントが一覧）。Lambda の `MemorySize` は 512（dominion・pokemon-card-game のカードのデータが大きく、まとめると読み込みが重くなるため）
- 直下の `package.json` の `build:server` が束ね、`deploy:server` がデプロイする（下の「手で流すコマンド」）

  - `scripts/build-server.mjs` は、esbuild を `--bundle --splitting --platform=node --format=esm --target=node22 --external:@aws-sdk/*`（出力は `server/dist/`、拡張子 `.mjs`、chunk は `server/dist/chunks/`）で動かす
  - `--splitting` でゲームごとに別のファイル（chunk）になり、`import()` したゲームだけが読み込まれる。入口は `server/dist/handler.mjs` のまま（template の `Handler: handler.handler` を変えなくてよい）
  - 束ねた後で、`server/src/game-definition.js` のある全ゲームが chunk になったかを metafile で確かめ、欠けていれば失敗する（CLI の1行ではこれができないので、スクリプトにした）
  - `scripts/server-inputs.mjs`：metafile から「サーバーが読む入力のファイル」の一覧を出し、`deploy-server.yml` の `on.push.paths`（デプロイの引き金）と突き合わせる。サーバーが読むのに引き金から外れているファイルは「見落とし」（テスト `scripts/server-inputs.test.mjs` が落とす。CI の「Check bundle inputs」は警告だけ）、引き金だがサーバーが読まないファイルは「余分」（`node scripts/server-inputs.mjs --report` で一覧する。画面だけの変更でデプロイが動くだけで、止めはしない）
  - テスト `scripts/server-bundle.test.mjs`：一時フォルダに束ね、偽の `@aws-sdk`（DynamoDB はメモリ、送信は記録だけ）で `handler.mjs` を読み込み、`?game=azul` の接続・部屋づくり（キーが `ROOM#<4桁>`、`gameName` が `azul`）・知らないゲームの 400・切断、全ゲームの chunk の読み込みを確かめる（AWS にはつながない）
  - `server/dist/`・`server/.aws-sam/` は `.gitignore` 済み
- 手元で試すサーバーは、直下の `npm run dev:online`（`scripts/dev-online.mjs`。全ゲームを1つのポートで。`startMultiDevServer`）
- 2人の画面での通し試験は `node scripts/online-e2e.mjs <g>`（ヘッドレス Chrome。AWS は使わない）

### GitHub Actions（`.github/workflows/deploy-server.yml`）

main への push で、サーバーが読むファイルが変わったときに自動でデプロイする（ジョブの分け方とテストは [testing.md](testing.md)）。

- Secret の `AWS_DEPLOY_ROLE_ARN` がないときは、デプロイを飛ばす（失敗にはならない）
- `id-token: write` を持つのは `deploy` のジョブだけで、そのジョブは checkout も `npm ci` もせず、ビルドのジョブが作った `template.yaml`・`samconfig.toml`・`dist/` を受け取って `sam deploy` する（依存の導入スクリプトが動くジョブから、AWS に認証できるトークンを取れないようにするため）
- 動く条件：ほぼ全ゲームがサーバーに入るので、ゲームは丸ごと見る（サーバーは画面側の `js/` のロジックも読み込むため）

  ```yaml
  on:
    push:
      branches: [main]
      paths:
        - 'server/**'
        - 'packages/netplay-kit/server/**'
        - 'games/*/server/**'
        - 'games/*/public/js/**'
        # 画面専用のファイルは除外する（paths は {a,b} を使えないので1行ずつ）
        - '!games/*/public/js/netplay/**'
        - '!games/*/public/js/sound/**'
        - '!games/*/public/js/help-pictures.js'
        - '!games/*/public/js/help-tabs/help-tabs.js'
        - '!games/*/public/js/stats.js'
        - '!games/*/public/js/pwa.js'
        - '!games/*/public/js/pwa.mjs'
        - '!games/*/public/js/sw-core.js'
        - '!games/*/public/js/safe-storage.js'
        # ほか main.js・ui.js・game-controller.js など（実際の一覧は deploy-server.yml）
    workflow_dispatch:
  ```

  - 除外してよいのは、metafile のサーバー入力に、そのファイル名のものが1つもないものだけ。同じ名前でも、サーバーが読むゲームが1つでもあるもの（`motion/motion.js`・`daily.js` など）、ゲームごとに中身が違うもの（`game.js`・`rules.js`・`cpu-player.js` など）は除外しない。足したあとは `node scripts/server-inputs.mjs --report` で見落としが 0 のままか確かめる


### IAM

- スタック `web-games-github-deploy`（netplay-kit の `template/github-deploy.yaml` に `GameName=web-games`）に、ロール `web-games-github-deploy`（GitHub Actions が使う。信頼するのは `repo:123yoshidandy/asobiba:ref:refs/heads/main` だけ）と `web-games-cfn-deploy`（CloudFormation が使う）がある
- `web-games-cfn-deploy` が作れるのは、`web-games-online-*` のリソースと、成果物の `web-games-online/` の下だけ
- OIDC のプロバイダはアカウントに1つで、スタック `netplay-github-oidc`（netplay-kit の `template/github-oidc.yaml`）が持つ。`web-games-github-deploy` はこれを信頼しているので、**`netplay-github-oidc` は消さない**（消すと GitHub Actions のデプロイがすべて失敗する）

## 手で流すコマンド

通常のデプロイは CI（main への push）に任せる。手元からは、作り直すときと非常時だけ使う。リポジトリの直下で流し、`<プロフィール>` は AWS CLI のプロフィール。

```sh
# IAM のロールのスタックを作り直し、ロールの ARN を Secret AWS_DEPLOY_ROLE_ARN に入れる（gh でログインしておく）
packages/netplay-kit/scripts/setup-github-deploy.sh <プロフィール>

# 手元からのデプロイ（変更セットを見せて確かめるので y で進める）
AWS_PROFILE=<プロフィール> npm run deploy:server

# 接続先の URL（出力の WebSocketUrl）を変えたときは、online-url.js に書く（まず --dry-run）
node scripts/set-online-url.mjs <wss-url> --dry-run
node scripts/set-online-url.mjs <wss-url>

# ワークフローを手で動かす
gh workflow run deploy-server.yml --repo 123yoshidandy/asobiba
```

`npm run deploy:server` は、`server`・`packages/netplay-kit/server`・`games` に未コミット・未追跡の変更があるときと、`git fetch origin main` のあとの `HEAD` が `origin/main` と違うときに止まる（書きかけや push していない版が本番に載らないように。`scripts/check-clean-for-deploy.mjs`）。通れば、束ねたサーバー・図鑑・要望のテストを流してからデプロイする。非常時にあえて載せるときだけ `ALLOW_DIRTY=1 npm run deploy:server`。

## 元のスタックの片付け（前からの7本）

前からの7本の元のサーバー（`<g>-online` の7スタック。テーブルも一緒に消える）と、そのロールのスタック（`<g>-github-deploy` の7スタック）は、2026-12-23 に削除した。今あるスタックは次のとおり。

- `web-games-online`（本体）
- `web-games-github-deploy`（デプロイ用のロール）
- `web-games-feedback-sync`
- `netplay-github-oidc`（OIDC のプロバイダ。**消さない**）
- `aws-sam-cli-managed-default`（SAM の共有のバケット）

残っていること（このリポジトリからは確かめていない）:

- 元のリポジトリの GitHub Pages を、新しい URL への転送にする（元のサーバーはもうないので、元のページではオンライン対戦につながらない。直下の `index.html` を `https://123yoshidandy.github.io/asobiba/<g>/` への転送にし、招待の `?room=` も引き継ぐ。`public/` を直接開いている PWA は `public/index.html` も直す）
- 元のリポジトリの `deploy-server.yml` と Secret `AWS_DEPLOY_ROLE_ARN` を消す（今のリポジトリの Secret は使用中なので消さない）
- SAM の共有のバケットの `<g>-online/` の下の成果物を消す（任意）
- このリポジトリの7本の `server/template.yaml`・`samconfig.toml`・`handler.js`・`deploy:server` を消す（削除したスタックの設定。流すと古い構成のスタックが作られる）

## 気をつけること

- 1つの Lambda に全ゲームが入るので、1つのゲームのサーバーの不具合（例外で落ちる・重い処理）が、ほかのゲームに響きうる。ゲームの処理の例外は RoomService が受けて `error` を返す
- CloudWatch のログは1つのロググループにまとまる
- ステージの受け付けの上限は、全ゲームの合計になる

## 部屋をゲームに縛らない設計（#34）

部屋はゲームに縛られない。部屋のレコードが `gameName`（今のゲームの名前）を正として持ち、キーは `ROOM#部屋番号` で全ゲーム共通（部屋番号は4桁のまま）。接続の `?game=` は、部屋を作るときの既定のゲームとしてだけ使う。部屋に入ったあとは部屋の `gameName` が正になる。

- サーバー（netplay-kit 1.17.0）：`RoomService` は定義レジストリ方式で、`loadGame(名前)` で操作ごとに現在の定義を解決する。入口は統一 handler（`createUnifiedHandler`）。
- ゲームの変更（`setGame`）：ホストだけ、ロビーか対戦後のみ。対戦の状態・通算の記録（`carry`）は捨て、設定は新しいゲームの既定にし、`ready` を外し、`matchId` を増やす。人数が新しいゲームに合わないとき、観戦者がいて観戦できないゲームに変えるときは断る。CPU は、新しいゲームが使えなければ外す。`lobby` には `game`（今のゲームの名前）が付く。
- クライアント：待合室（`netplay-lobby.js`）にホストだけの「別のゲームで遊ぶ」があり、一覧は入口の `games.json`（`build-site.mjs` が出す）から読む。`lobby` の `game` が自ページと違うメンバーは、部屋番号を持ってそのゲームのページへ自動で移る。参加情報は部屋番号ごとに全ゲームで共有する（`netplay.session.<部屋番号>`。同じ名前の人のものだけ使う）ので、移った先でも同じ席に戻れる。
- 横断の一覧：全ゲームの待っている部屋の一覧（`GET /rooms`）は、索引 `OpenRooms` を引く（`DynamoStore.listOpenRooms`）。`gameName` は索引に写っていないので、索引の行だけではゲームが分からない部屋は元のテーブルから読む（既存の索引の投影を変えるには索引の作り直しが必要なため、投影は変えていない）。
- 移行：移行前のキー（`ROOM#<ゲーム>#<部屋番号>`）の部屋は、読むときだけフォールバックで探し、保存のときに今のキーへ移る（`DynamoStore.getLegacyRoom`）。部屋の期限は2日なので、このフォールバックはもう消してよい（まだ残っている）。
