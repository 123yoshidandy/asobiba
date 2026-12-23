# オンライン対戦のサーバーを1つにまとめる計画

今は、オンライン対戦のある7本（dominion・katan・lucky-numbers・mine-blocks・panel-de-pon・pokemon-card-game・wordle）が、それぞれ別の AWS のスタックを持っている。これを web-games の1つのスタック（`web-games-online`）にまとめる手順。オンライン対戦を新しく入れるゲーム（azul・seven-wonders から順に、ほぼ全ゲーム）は、はじめからこのスタックだけを使う。

AWS の操作（デプロイ、IAM のスタックの作成・削除）と GitHub の Secret の登録は、ユーザーが行う。

## 今の形

ゲームごとに、次の組を持っている（`<g>` はゲームの名前）。

| もの | 名前・場所 |
|---|---|
| サーバーのスタック | `<g>-online`（`games/<g>/server/template.yaml`・`samconfig.toml`） |
| 中身 | DynamoDB のテーブル1つ（`pk` だけのキー。`ROOM#部屋番号`・`CONN#接続ID`、pokemon-card-game は `SHARED_DECK#ID` も）、Lambda 1つ、WebSocket の API 1つ（ステージ `prod`） |
| 受け付けの上限（ステージ） | 毎秒10・瞬間20。panel-de-pon だけ毎秒50・瞬間100 |
| デプロイ | 元のリポジトリの `.github/workflows/deploy-server.yml`（main への push で `npm test` → `npm run build:server` → `sam deploy`） |
| IAM | ロールのスタック `<g>-github-deploy`（netplay-kit の `template/github-deploy.yaml` に `GameName=<g>`）。中身は `<g>-github-deploy`（GitHub Actions が使う）と `<g>-cfn-deploy`（CloudFormation が使う）の2つのロール。Secret `AWS_DEPLOY_ROLE_ARN` は元のリポジトリにある |
| OIDC のプロバイダ | アカウントに1つ（`github-oidc.yaml`）。まとめた後もそのまま使う |
| 画面の接続先 | 各ゲームに書いた定数（下の表） |

画面の接続先は、全ゲームで1か所（リポジトリ直下の `online-url.js`）に書く。各ゲームの `public/js/online-config.js` は `GAME` だけで、`?game=<名前>` は `resolveOnlineServerUrl`（`netplay-lobby.js`）が付ける（前からの7本も同じ形に揃えた。mine-blocks だけは普通の `<script>` で読むので、`index.html` が `../online-url.js` を先に読む。pokemon-card-game は、`online-controller.js` の定数をやめて `online-config.js` を足した）。

サーバー側の部屋の処理は、web-games に移したときに、各ゲームの写し（`server/netplay/`）をやめて `packages/netplay-kit/server/` を import する形にした（1.9.0）。画面側（`js/netplay/`）は写しのまま。

## まとめた後の形

- スタックは `web-games-online` の1つ。テーブル1つ・Lambda 1つ・WebSocket の API 1つ（ステージ `prod`）
- **ゲームの種類は、つなぐときの URL で選ぶ**：`wss://<API>.execute-api.ap-northeast-1.amazonaws.com/prod?game=dominion`
  - `$connect` で `game` を確かめ（知らない名前なら 400 で断る）、接続ごとに「どのゲームか」を記録する
  - それ以降のメッセージは、記録したゲームの部屋の処理（今の各ゲームの `handler`）に渡す
  - 部屋はゲームの中で作るので、「部屋を作るときに、そのゲームの部屋になる」。ほかのゲームの部屋番号では入れない（キーが分かれているので見つからない）
- 画面側
  - どのゲームも、`online-url.js` に API の URL（`wss://<API>/prod`）を1か所書くだけ（`?game=<名前>` は付けない）。`?game=<名前>` は netplay-kit の `resolveOnlineServerUrl`（`netplay-lobby.js`）が付ける。空のあいだは、公開したページで「オンラインで遊ぶ」を出さず、ゲーム一覧の「オンライン」の印も付かない（`scripts/portal/metadata.mjs` の `hasDeployedOnline`）

ほかの選び方と、選ばなかった理由:

- 部屋を作るメッセージ（`create`）に `game` を足す：画面側の netplay の写し7つと、join・listRooms・再接続の全部に手が入る。接続で決めれば、それより後の処理は今のまま
- ゲームごとにステージを分ける（`/dominion` など）：Lambda で `requestContext.stage` を見るだけで済むが、ステージの数に上限（既定で1つの API に10）があり、オンライン対戦を足すたびにステージが増える

## 変えるファイル

### 1. netplay-kit（`packages/netplay-kit/`）… 1.10.0 で済み

- `server/dynamo-store.js`・`server/memory-store.js`：キーの頭（`keyPrefix`）。部屋は `ROOM#<game>#部屋番号`、公開の部屋の一覧の Scan も `begins_with(pk, 'ROOM#<game>#')`。接続 `CONN#接続ID` は頭を付けない。`keyPrefix` を渡さなければ今と同じ（今の各スタックのテーブルとも合う）
- `server/handler.js`：`createHandler(game, { tableName, keyPrefix })`
- `server/router.js`：`createRouter({ loadGame, tableName })`
  - `loadGame(name)` は、ゲームの名前からそのゲームの定義（か、定義を export するモジュール）を返す関数。決め打ちの一覧は持たない（ゲームが増えても router を直さない）。読み込むのは、つながったゲームだけ
  - `$connect`：`event.queryStringParameters?.game` が `server/game-name.js` の形（`games/` のフォルダ名と同じ形）で、`loadGame` が定義を返すときだけ受け付ける。ほかは `{ statusCode: 400 }`。受け付けたら `GAME#接続ID` に `{ game, expiresAt }` を書く
    - `CONN#接続ID` とは別の項目にする。`CONN#` は部屋を出る（leave）と消えるが、接続はつながったままで、次の部屋を作れるようにするため
  - `$default`・`$disconnect`：Lambda の中のキャッシュ（接続ID → ゲーム）か、なければ `GAME#接続ID` を読み、そのゲームの定義で処理する。`$disconnect` のあとで `GAME#接続ID` を消す。ゲームの分からない接続のメッセージは 400
- `server/dev-server.js`：`startMultiDevServer({ load })`。手元のテスト用サーバーを1つのポートで全ゲーム分動かす（`?game=` で選ぶ。保存先は1つの MemoryStore を共有し、ゲームごとに `keyPrefix` を付ける。AWS と同じ形）
- `client/netplay-lobby.js`：入口とロビーの共通の画面と、接続先の `resolveOnlineServerUrl`（各ゲームに同期する）
- テスト：`test/router.test.js`（知らないゲームを断る、ゲームごとに1回だけ読み込む、Lambda が入れ替わっても保存先から読む、別のゲームの部屋番号では入れない、公開の部屋の一覧はそのゲームだけ）、`test/dynamo-store.test.js`（キーの形）、`test/multi-dev-server.test.js`（実際の WebSocket で2つのゲーム）

### 2. 各ゲーム（`games/<g>/server/src/`）… 済み

- 各ゲームは `game-definition.js` だけを置く（`handler.js` は書かない）。まとめたサーバーは `keyPrefix` を渡さず、部屋は `ROOM#部屋番号` で全ゲーム共通（ゲームの名前は部屋の `gameName` に持つ）。`handler.js`（`createHandler(game, { keyPrefix: '<g>' })`）が残るのは、前からの7本の個別デプロイ用だけ
  - web-games の handler は、元のリポジトリのデプロイには使われない（元のスタックは元のリポジトリからデプロイする）ので、元のスタックには響かない。ただし、web-games に残した7本の `samconfig.toml` で元のスタックをデプロイし直すと、そのスタックの部屋のキーにも頭が付く（その時点で開いている部屋は見えなくなるが、部屋はもともと期限で消えるもの）
- pokemon-card-game は、共有デッキ（`SHARED_DECK#`）を同じテーブルに置いている。キーがほかのゲームと重ならないので、そのままでよい。共有デッキの操作は部屋に入る前の要求なので、`server/src/handler.js` が `$default` のメッセージのうち共有デッキの操作だけを、部屋の処理（router）の前に `games/pokemon-card-game/server/src/shared-decks-handler.js` へ渡す（個別デプロイ用の `handler.js` も同じ関数を使う。テストは `scripts/server-bundle.test.mjs`）
- 前からの7本の `server/template.yaml`・`samconfig.toml`・`package.json` の `deploy:server` は、切り替えが済むまで残す（元のスタックを直すときのため）。消すのは「元のスタックを消す」の段階

### 3. web-games の直下に、まとめたサーバーを置く … 済み

```
server/
  src/handler.js    … createRouter に、ゲームの定義を読み込む関数を渡す
  template.yaml     … netplay-kit の template/template.yaml の写し（AppName と上限は samconfig.toml で渡す）
  samconfig.toml
```

- `server/src/handler.js`

  ```js
  import { createRouter } from 'netplay-kit/server/router.js';

  // ゲームの一覧は書かない。esbuild は、この形の import() を games/*/server/src/game-definition.js の全部としてまとめる
  export const handler = createRouter({
      loadGame: (name) => import(`../../games/${name}/server/src/game-definition.js`)
  });
  ```

  - オンライン対戦を入れたゲーム（`server/src/game-definition.js` があるゲーム）は、ビルドし直すだけで加わる。`loadGame` に渡る名前は router が形を確かめてから使う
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
- `template.yaml`：netplay-kit の見本のまま。Lambda の `MemorySize` は 256 → 512 にする（dominion・pokemon-card-game のカードのデータが大きく、まとめると読み込みが重くなるため）
- 直下の `package.json` の scripts に足す

  ```json
  "build:server": "node scripts/build-server.mjs",
  "deploy:server": "npm run build:server && cd server && sam deploy"
  ```

  - `scripts/build-server.mjs` は、esbuild を `--bundle --splitting --platform=node --format=esm --target=node22 --external:@aws-sdk/*`（出力は `server/dist/`、拡張子 `.mjs`、chunk は `server/dist/chunks/`）で動かす
  - `--splitting` でゲームごとに別のファイル（chunk）になり、`import()` したゲームだけが読み込まれる。入口は `server/dist/handler.mjs` のまま（template の `Handler: handler.handler` を変えなくてよい）
  - 束ねた後で、`server/src/game-definition.js` のある全ゲームが chunk になったかを metafile で確かめ、欠けていれば失敗する（CLI の1行ではこれができないので、スクリプトにした）
  - `scripts/server-inputs.mjs`：metafile から「サーバーが読む入力のファイル」の一覧を出し、`deploy-server.yml` の `on.push.paths`（デプロイの引き金）と突き合わせる。サーバーが読むのに引き金から外れているファイルは「見落とし」（テスト `scripts/server-inputs.test.mjs` が落とす。CI の「Check bundle inputs」は警告だけ）、引き金だがサーバーが読まないファイルは「余分」（`node scripts/server-inputs.mjs --report` で一覧する。画面だけの変更でデプロイが動くだけで、止めはしない）
  - テスト `scripts/server-bundle.test.mjs`：一時フォルダに束ね、偽の `@aws-sdk`（DynamoDB はメモリ、送信は記録だけ）で `handler.mjs` を読み込み、`?game=azul` の接続・部屋づくり（キーが `ROOM#<4桁>`、`gameName` が `azul`）・知らないゲームの 400・切断、全ゲームの chunk の読み込みを確かめる（AWS にはつながない）
  - `server/dist/`・`server/.aws-sam/` は `.gitignore` 済み
- 手元で試すサーバーは、直下の `npm run dev:online`（`scripts/dev-online.mjs`。全ゲームを1つのポートで。`startMultiDevServer`）。前からの7本の `npm run dev:server -w games/<g>` も、切り替えまでは残る
- 2人の画面での通し試験は `node scripts/online-e2e.mjs <g>`（ヘッドレス Chrome。AWS は使わない）

### 4. GitHub Actions（`web-games/.github/workflows/deploy-server.yml`）… 置いた（Secret が入るまでは動かない）

netplay-kit の `template/deploy-server.yml` をもとに、次を変える。

- Secret の `AWS_DEPLOY_ROLE_ARN` がないあいだは、デプロイを飛ばす。ジョブの `if` では secrets を読めないので、先に `check` のジョブが Secret の有無を調べ、`deploy` のジョブはそれを見て動く（ないときは skipped になり、失敗にはならない）
- ジョブは3つに分ける（`check` → `build` → `deploy`）。`build` は `npm ci`・テスト・`npm run build:server` を流し、`id-token` を持たない。`sam deploy` に必要な `template.yaml`・`samconfig.toml`・`dist/` だけを成果物 `server-deploy-package`（保持1日）に入れる。`deploy` は `id-token: write` を持つが、checkout も `npm ci` もせず、成果物を `server/` に受け取って、AWS の認証・SAM CLI の用意・`sam deploy` だけを行う。分けた理由は、依存（導入スクリプトを含む）が動くジョブから、AWS に認証できる OIDC のトークンを取れないようにするため（レビューの B-02）。`sam build` は使っていない（`CodeUri` は束ね済みの `dist/`）ので、`deploy` に `node_modules` は要らない。ワークフロー全体の `permissions` は `contents: read` だけで、`pages.yml` も同じく、`pages: write`・`id-token: write` は deploy-pages のジョブだけに付ける

- `env.GAME` は `web-games`（リポジトリの名前なので、そのままでも `web-games` になる）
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

  - 除外してよいのは、metafile のサーバー入力に、そのファイル名のものが1つもないものだけ。同じ名前でも、サーバーが読むゲームが1つでもあるもの（`motion/motion.js`・`daily.js` など）、ゲームごとに中身が違うもの（`game.js`・`rules.js`・`cpu-player.js` など）は除外しない。足したあとは `node scripts/server-inputs.mjs --report` で見落としが 0 のままか確かめる（余分は 1136 個から 455 個に減った）

- テストは、サーバーまわりの直下のスクリプトのテスト（束ねたサーバーの読み込み `server-bundle.test.mjs`・図鑑 `dex.test.mjs`・要望 `feedback.test.mjs`・入力の突き合わせ `server-inputs.test.mjs`）と、変わったゲームと netplay-kit を流す（`scripts/changed-games.mjs` の選び方）。全ゲームのサーバーが1つの Lambda に入るので、netplay-kit のサーバー側が変わったとき・手で動かしたとき・比べる元がないときは、全ゲームと netplay-kit を流す
- ビルドとデプロイは、直下の `npm run build:server` と、`working-directory: server` の `sam deploy --role-arn ...web-games-cfn-deploy --s3-prefix web-games-online ...`（今と同じ形）

### 5. IAM

既存のロールは変えない。新しいロールのスタックを1つ作る。

- netplay-kit の `template/github-deploy.yaml` はゲームの名前を受け取る作りなので、そのまま `GameName=web-games` で作れる
  - できるもの：スタック `web-games-github-deploy`、ロール `web-games-github-deploy`（信頼するのは `repo:123yoshidandy/asobiba:ref:refs/heads/main` だけ）と `web-games-cfn-deploy`
  - `web-games-cfn-deploy` が作れるのは、`web-games-online-*` の Lambda・テーブル・ロググループ・実行ロールと、成果物の `web-games-online/` の下だけ。スタック `web-games-online` のリソースの名前は、この形になる
- 実行（ユーザー）：`packages/netplay-kit/scripts/setup-github-deploy.sh <プロフィール> web-games`
  - ロールのスタックを作り、ロールの ARN を web-games の Secret `AWS_DEPLOY_ROLE_ARN` に入れる（GitHub に web-games のリポジトリができてから）
- OIDC のプロバイダは、今のものをそのまま使う

## 切り替えの順番

1. netplay-kit に `keyPrefix` と `router.js` を足し、テストを通す（「変えるファイル」の1。1.10.0 で済み）。各ゲームの `handler.js` に `keyPrefix` を渡す（2。前からの7本も含めて済み）。この時点では、元のスタックには何も起きない
2. 直下に `server/` と scripts を足し、`npm run build:server` で `server/dist/` にゲームごとの chunk ができることを確かめる（3。済み：100本すべてが chunk になり、偽の AWS で読み込めることをテストで確かめた）
3. IAM のロールのスタックを作る（5、ユーザー）
4. 最初のデプロイは手元から行う（ユーザー）：`npm run deploy:server`。出力の `WebSocketUrl` を控える
5. 新しいスタックで遊べるかを確かめる。画面は今の接続先のまま、URL で接続先だけを変えて開く（`?server=` の値は、`?` と `=` を含むので URL エンコードする）
   - 例：`https://123yoshidandy.github.io/asobiba/dominion/?server=wss%3A%2F%2F<API>.execute-api.ap-northeast-1.amazonaws.com%2Fprod%3Fgame%3Ddominion`
   - 7本と、新しく入れたゲームのいくつかで、部屋を作る・2人目が入る・CPU を足す・始める・再接続、を確かめる。別のゲームの部屋番号で入れないことも確かめる
6. pokemon-card-game の共有デッキを、古いテーブルから新しいテーブルへ写す（ユーザー。古いテーブルの `SHARED_DECK#` の項目を Scan して、新しいテーブルに BatchWrite する。部屋・接続は期限で消えるものなので写さない）
7. 接続先を書く。リポジトリ直下の `online-url.js` に、`wss://<API>.execute-api.ap-northeast-1.amazonaws.com/prod` を書く（`?game=` は付けない。全ゲームで1か所）。公開したページに「オンラインで遊ぶ」が出て、ゲーム一覧に「オンライン」の印が付く
   - 書くスクリプト：`node scripts/set-online-url.mjs <wss-url> [--dry-run]`（テストは `scripts/set-online-url.test.mjs`）。ゲームのファイルは書き換えない
   - 前からのもの（dominion・katan・lucky-numbers・pokemon-card-game）も同じ（各 `handler.js` には `keyPrefix` を渡し済み。接続先には `?game=<名前>` が付く）
8. web-games の `deploy-server.yml` を置き、以後は main への push でデプロイされるようにする（4。ファイルは置いた。Secret の `AWS_DEPLOY_ROLE_ARN` が入ると動き出す）
9. web-games の GitHub Pages を公開する（別の作業）。ここで、新しい URL（`https://123yoshidandy.github.io/asobiba/<g>/`）の画面が、新しいサーバーにつながる

## ユーザーが流すコマンド（切り替えの順番の3〜8）

web-games の直下で流す。`<プロフィール>` は AWS CLI のプロフィール。

```sh
# 0. 手元で確かめる（AWS は使わない）
npm ci
node --test "scripts/**/*.test.mjs"
npm run build:server

# 1. IAM：ロールのスタック web-games-github-deploy（ロール web-games-github-deploy・web-games-cfn-deploy）を作り、
#    ロールの ARN を web-games の Secret AWS_DEPLOY_ROLE_ARN に入れる（gh でログインしておく）
#    Secret が入った時点で deploy-server.yml が有効になる（以後、server/ などが変わった main への push でデプロイする）
packages/netplay-kit/scripts/setup-github-deploy.sh <プロフィール> web-games

# 2. 最初のデプロイ（手元から。変更セットを見せて確かめるので y で進める）
AWS_PROFILE=<プロフィール> npm run deploy:server

# 3. 接続先の URL を控える（出力の WebSocketUrl と同じ）
url=$(aws cloudformation describe-stacks --stack-name web-games-online \
  --query "Stacks[0].Outputs[?OutputKey=='WebSocketUrl'].OutputValue" --output text \
  --region ap-northeast-1 --profile <プロフィール>)
echo "$url"

# 4. 新しいスタックで遊べるかを、?server= で確かめる（切り替えの順番の5。値は URL エンコードする）
node -e 'console.log(encodeURIComponent(process.argv[1] + "?game=dominion"))' "$url"

# 5. 接続先を online-url.js に書く（まず --dry-run で何が変わるかを見る）
node scripts/set-online-url.mjs "$url" --dry-run
node scripts/set-online-url.mjs "$url"
git diff --stat   # 確かめてからコミット・push

# 6. ワークフローを手で動かして確かめる（deploy-server.yml が main に入ってから。Secret がなければ deploy は skipped）
gh workflow run deploy-server.yml --repo 123yoshidandy/asobiba
gh run list --workflow deploy-server.yml --repo 123yoshidandy/asobiba --limit 1
```

- 5 は、前からの7本（`?game=<名前>` 付き）と新しく入れたゲーム（そのままの URL）を一度に書く。7本の定数を新しい URL に変えると、新しい URL の画面は新しいスタックにつながる（元のリポジトリの Pages は元のスタックのまま）
- 通常のデプロイは CI（main への push）に任せ、手元からは初回と非常時だけ行う。`npm run deploy:server` は、`server`・`packages/netplay-kit/server`・`games` に未コミット・未追跡の変更があるときと、`git fetch origin main` のあとの `HEAD` が `origin/main` と違うときに止まる（作業フォルダのゲームの書きかけや、古い版・push していない版が本番に載るため。`scripts/check-clean-for-deploy.mjs`）。通れば、束ねたサーバー・図鑑・要望のテストを流してからデプロイする。非常時にあえて載せるときだけ `ALLOW_DIRTY=1 npm run deploy:server`（npm の `--` の引数は、最後の `sam deploy` に付いてしまうので、環境変数で渡す。スクリプトを直に流すなら `--allow-dirty` も使える）
- 2 の手元のデプロイは、ユーザーのプロフィールの権限で動く（`web-games-cfn-deploy` のロールは使わない）。1 より先に 2 を流してもよい

## 元のスタックを消す時期

元のリポジトリの GitHub Pages（`https://123yoshidandy.github.io/<g>/`）は、元のサーバーにつながったまま動き続ける。すぐには消さない。

1. 元のリポジトリの Pages を、新しい URL へ移す（直下の `index.html` を `https://123yoshidandy.github.io/asobiba/<g>/` への転送にする。招待の `?room=` も引き継ぐ。今の転送用の index.html と同じ書き方）。ただし、元のリポジトリの `public/` の中を開いている PWA（ホーム画面に置いたもの）は、転送を通らない。`public/index.html` も転送にするか、画面に「新しい場所に移りました」と出す
2. 元のリポジトリの `deploy-server.yml` を止める（ファイルを消すか、リポジトリをアーカイブする）。止めないと、元のリポジトリに push したときに、古いスタックが更新される
3. 転送を入れてから、少なくとも2週間あける（部屋の期限が切れ、PWA が新しい版を読み込むのを待つ。CloudWatch のログで、古い Lambda が呼ばれなくなったことを確かめる）
4. 古いスタックを消す（ユーザー）：`<g>-online` を7つ。テーブルもスタックと一緒に消えるので、共有デッキを写し終えてから
5. 古いロールのスタック `<g>-github-deploy` を7つ消す。元のリポジトリの Secret `AWS_DEPLOY_ROLE_ARN` も消す
6. SAM の共有のバケットに残る `<g>-online/` の下の成果物を消す（任意）
7. 各ゲームの `server/template.yaml`・`samconfig.toml` と、`package.json` の `deploy:server` を消す。README のサーバーの節を、直下のサーバーを指すように直す

## 気をつけること

- 1つの Lambda に全ゲームが入るので、1つのゲームのサーバーの不具合（例外で落ちる・重い処理）が、ほかのゲームに響きうる。ゲームの処理の例外は RoomService が受けて `error` を返す作りなので、落ちることはまずないが、デプロイの前にテストを必ず流す（ワークフローでそうする）
- CloudWatch のログが1つのロググループにまとまる。ログの1行に `game` を足すと、ゲームごとに絞りやすい（router で `console.log` するときに付ける）
- `GAME#接続ID` の書き込みが、接続ごとに1回増える（DynamoDB の課金は使った分だけなので、遊ぶ人の数からすれば無視できる）

## 部屋をゲームに縛らない設計（#34）

部屋はゲームに縛られない。部屋のレコードが `gameName`（今のゲームの名前）を正として持ち、キーは `ROOM#部屋番号` で全ゲーム共通（部屋番号は4桁のまま）。接続の `?game=` は、部屋を作るときの既定のゲームとしてだけ使う。部屋に入ったあとは部屋の `gameName` が正になる。

- サーバー（netplay-kit 1.17.0）：`RoomService` は定義レジストリ方式で、`loadGame(名前)` で操作ごとに現在の定義を解決する。入口は統一 handler（`createUnifiedHandler`）。
- ゲームの変更（`setGame`）：ホストだけ、ロビーか対戦後のみ。対戦の状態・通算の記録（`carry`）は捨て、設定は新しいゲームの既定にし、`ready` を外し、`matchId` を増やす。人数が新しいゲームに合わないとき、観戦者がいて観戦できないゲームに変えるときは断る。CPU は、新しいゲームが使えなければ外す。`lobby` には `game`（今のゲームの名前）が付く。
- クライアント：待合室（`netplay-lobby.js`）にホストだけの「別のゲームで遊ぶ」があり、一覧は入口の `games.json`（`build-site.mjs` が出す）から読む。`lobby` の `game` が自ページと違うメンバーは、部屋番号を持ってそのゲームのページへ自動で移る。参加情報は部屋番号ごとに全ゲームで共有する（`netplay.session.<部屋番号>`。同じ名前の人のものだけ使う）ので、移った先でも同じ席に戻れる。
- 横断の一覧：全ゲームの待っている部屋の一覧（`GET /rooms`）は、索引 `OpenRooms` を引く（`DynamoStore.listOpenRooms`）。`gameName` は索引に写っていないので、索引の行だけではゲームが分からない部屋は元のテーブルから読む（既存の索引の投影を変えるには索引の作り直しが必要なため、投影は変えていない）。
- 移行：移行前のキー（`ROOM#<ゲーム>#<部屋番号>`）の部屋は、読むときだけフォールバックで探し、保存のときに今のキーへ移る。部屋の期限は2日なので、新しいサーバーのデプロイから2日以上たってからフォールバックを消す。
