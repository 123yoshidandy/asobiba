# あそびば（asobiba）

ブラウザで遊ぶゲームを集めた作品集です（ゲームは `games/` に並んでいます）。公開のページは https://123yoshidandy.github.io/asobiba/ です（GitHub のリポジトリ名は asobiba）。

## 構成

- `games/<名前>/` … ゲームごとのフォルダ。それぞれに `package.json`・`public/`（公開するファイル）・`test/` があります。オンライン対戦のあるゲームは `server/src/`（ゲームの定義）も持ちます
- `packages/` … 複数のゲームで使う共通の部品。画面で動くコードは、ビルドの仕組みがないので、ゲームごとに写しを持っています
  - `netplay-kit` … オンライン対戦（サーバー側と、画面側の写しの元）
  - `sound` … BGM と効果音の再生エンジン（各ゲームの写しの元）と、曲の検査
  - `test-kit` … テストの道具（PWA の検査 `describePwa`・オンライン対戦の検査 `testOnline`。全ゲームのテストが使う）
  - `motion`・`random`・`pwa`・`help-tabs`・`clock`・`cpu-level`・`storage`・`puzzle-kit`・`solo-race-kit` … 動き・シード付きの乱数・service worker・遊び方のタブ・対局時計・CPU の強さ・端末への保存・論理パズル・ひとり用ゲームのオンライン対戦の部品（[docs/architecture.md](docs/architecture.md) の「共通部品の写し」）
- `server/` … オンライン対戦と記録などのサーバー（AWS SAM）。全ゲームで1つ
- `scripts/` … テストや公開、決まりと画面の検査の道具
- `docs/` … 開発の文書。ゲームを足す・直すときに読むものは、[docs/README.md](docs/README.md) から選べます（ゲームの標準は [standards.md](docs/standards.md)）

## 使い方

```sh
npm ci                               # 直下で1回だけ（Node.js 22）
npm test -w games/no-thanks          # 1つのゲームのテスト
npm run test:game -- no-thanks katan # 名前を挙げたゲームのテスト
npm run test:all                     # 全ゲームのテスト
node --test "scripts/**/*.test.mjs"  # 直下のスクリプトのテスト（一覧のページの検索・決まりの表・画面の検査の判定など）
```

テストはゲームごとに流します。共通の部品（`packages/`）を変えたときだけ、それを使う全ゲームのテストを流します。

`node scripts/check-games.mjs` で、ゲームをまたいだ決まり（キャッシュの名前・保存の名前の頭が重ならない、service worker がほかのゲームのキャッシュを消さない、一覧のページの検索・絞り込みの情報がそろっている、各部品の写し（BGM のエンジンなど、`*.lock.json` を持つもの）が元と同じ、公開するファイルが `public/` にある、テストの設定が `vitest.base.js` を使う、[ゲームの標準](docs/standards.md)の必須の項目を満たす）を確かめます。`--skip-standards` を付けると、標準の確認だけを省きます（公開の前の確認で使う）。

## ゲームの標準

全ゲームの完成度をそろえるための項目（タイトル画面・遊び方・サウンドの ON/OFF・PWA のテストなど）を [docs/standards.md](docs/standards.md) に、各ゲームの達成状況の表は `node scripts/standards.mjs` で作れます（`_site/standards-status.md`。リポジトリには置かず、公開（pages.yml）の Job summary にも出ます）。ゲームを足したり直したりしたら、標準を満たすようにします。

```sh
node scripts/standards.mjs                  # 達成状況の表を _site/standards-status.md に作る（生成物。コミットしない）
node scripts/standards.mjs --check katan    # 必須の項目が欠けていれば一覧を出し、終了コード1（ゲームを省くと全部）
```

当てはまらない項目は、ゲームの package.json に理由付きで宣言します（`"standards": { "skip": { "<id>": "理由" } }`）。

### 画面の検査

ヘッドレス Chrome でゲームを開き、はみ出し・主要なボタン（一覧へのリンク・サウンドの切り替え・開始・遊び方）・開始・BGM・エラーを確かめます（`scripts/layout-check.mjs`。決まりと閾値は standards.md の「ブラウザでの画面の検査」）。

```sh
node scripts/layout-check.mjs abalone azul   # 手元：指定したゲームを、ゲームの向きのスマホの大きさだけで
node scripts/layout-check.mjs --sizes all    # 全ゲームを、スマホ縦・スマホ横・PC で（CI と同じ）
```

CI（`layout-check.yml`）は、main へのプッシュで全ゲームを4つに分けて流し、結果の表をジョブの概要に出します。失敗した画面の PNG は artifact に残ります。

## 公開

```sh
node scripts/build-site.mjs   # _site/ に集める（_site/<名前>/ と、ゲームの一覧の _site/index.html）
```

- 各ゲームの `public/` の中身を `_site/<名前>/` に写します
- ゲームの一覧のページは、各ゲームの manifest（名前・アイコン・色）から作ります
- 一覧のページでは、名前で探し、人数・ジャンル・時間・難しさ・遊んだことなどで絞り込めます。状態は URL（`?q=...&players=2&genre=協力`）に入るので、絞り込んだ一覧をそのまま共有できます
  - 人数は、公開するコードの `export const MIN_PLAYERS`・`MAX_PLAYERS`・`PLAYERS`・`PLAYER_COUNT`・`PLAYER_COUNTS` から取ります。オンライン対戦のあるゲームかどうかは `scripts/portal/metadata.mjs` が判定します
  - 原題とジャンルは、ゲームの package.json に書きます（例：`"portal": { "original": "Azul", "genres": ["タイル配置"] }`）。ジャンルは `scripts/portal/metadata.mjs` の `GENRES` から選びます。人数の定数がないゲームは `"players": [2]` のように遊べる人数を、名前が漢字や英字だけのゲームは `"aliases": ["しょうぎ"]` のように読みを足します
  - 検索・絞り込みの JS は `scripts/portal/` にあり、`_site/portal/` に写します。テストは `node --test scripts/portal/portal.test.mjs`
- 公開の URL は `https://123yoshidandy.github.io/asobiba/<名前>/` です
- 同じサイトに並ぶので、service worker は自分のゲームの古いキャッシュだけを消します（`CACHE_PREFIX`）。保存の名前（localStorage）も、ゲームごとに頭を変えています

## GitHub Actions

- `test.yml`：プルリクエストと main へのプッシュで動きます。ゲームをまたいだ確認・直下のスクリプトのテスト・共通の部品の写しの確認を流し、ゲームと共通の部品のテストは変わったものだけ流します（`scripts/changed-games.mjs`。共通の部品を変えたら、それを依存に書くかテストで import しているゲームや部品も流します。直下の `package.json`・`vitest.base.js` を変えたら全部流し、`scripts/` だけの変更ではゲームのテストは流しません。`scripts/` のテストは別の手順です）
- `layout-check.yml`：main へのプッシュで、全ゲームの画面の検査を流します（上の「画面の検査」）
- `pages.yml`：main へのプッシュで、`_site/` を集めて GitHub Pages に載せます（リポジトリの設定で、Pages の公開元を GitHub Actions にしておく）。集める前に `check-games.mjs --skip-standards` を流し、キャッシュや保存の名前が重なるなど、サイトが壊れる問題があれば止めます
- 3つは別々に流れます。テスト・標準の必須の項目・画面の検査が失敗しても、公開は止まりません

## オンライン対戦

オンライン対戦のあるゲームは、`games/<名前>/server/src/` に、ゲームの定義（`game-definition.js`）を持ちます。前から単独で公開していた7本は、1ゲームだけを受け持つ入口（`handler.js`）も持ちます。サーバーは全ゲームで1つ（スタック `web-games-online`、東京リージョン）で、直下の `server/`（AWS SAM。API Gateway の WebSocket・Lambda・DynamoDB）が、つながったゲームの定義を読み込みます。

- 作りと決まりは [docs/online.md](docs/online.md)、サーバーを1つにまとめた経緯と AWS の手順は [docs/server-merge.md](docs/server-merge.md)、部品の仕様は [packages/netplay-kit/README.md](packages/netplay-kit/README.md)
- 前から単独のリポジトリで公開していた7本（dominion・katan・lucky-numbers・mine-blocks・panel-de-pon・pokemon-card-game・wordle）も、ここに入っています。保存の名前（localStorage）は、もとの公開先と同じです（新しい公開先には、もとのデータは引き継がれません）。この7本の `games/<名前>/server/` には、まとめる前のスタック用の `template.yaml`・`samconfig.toml` と、1ゲームだけの `dev-server.js` が残っています。今の配備は、下の1つのスタックです

### サーバーのスクリプト

直下で実行します（`-w games/<名前>` は付けません）。

```sh
npm run dev:online                                 # 手元のテスト用サーバー。全ゲームを1つのポートで（ws://localhost:8787。PORT=8788 などで変えられる）
npm run build:server                               # Lambda 用に esbuild でまとめる（scripts/build-server.mjs。出力は server/dist/）
AWS_PROFILE=<プロフィール> npm run deploy:server   # 作業フォルダがきれいで origin/main と同じときだけ、サーバーのテストと build:server のあと、server/ で sam deploy
```

- 配備は、手元から `npm run deploy:server` するか、`deploy-server.yml`（main へのプッシュで動く。サーバーと、サーバーが読み込むゲームのロジックが変わったときだけ）に任せます
- 配備したら、出力の `WebSocketUrl` を、リポジトリ直下の `online-url.js` の1か所に書きます（`node scripts/set-online-url.mjs <wss://...>`）
- 手元の画面は、`?server=ws://localhost:<ポート>` で、テスト用サーバーにつなげます

### netplay-kit（オンライン対戦の共通部品）

- サーバー側は、各ゲームが `packages/netplay-kit/server/` を `netplay-kit/server/*.js` として import します（写しは持ちません）。netplay-kit を直すと、使っているゲームのサーバーがすぐ新しい版になるので、使っているゲームのテストを流します（CI は自動で流します）
- 画面側は、ビルドの仕組みがないので、各ゲームに写しを持たせています（`public/js/netplay/`）。写しを新しくするときは `node packages/netplay-kit/scripts/sync.mjs games/<名前>`、手で直されていないかは `node packages/netplay-kit/scripts/sync.mjs check games/<名前>` で確かめます（版は各ゲームの `netplay-kit.lock.json`）

### sound（BGM と効果音のエンジン）

- 曲は各ゲームが持ちます（`public/js/sound/bgm.js`）。ゲームの `js/music.js` が曲を流し、タイトル画面と遊ぶ画面の「サウンド」のボタン（`.sound-toggle`）1つで、BGM と効果音をまとめて ON/OFF します。入口のページの「設定」で、サウンドの初期値を「オフ」にできます（ゲームごとの保存がないときだけ効きます）
- 再生エンジン（`engine.js`・`engine.mjs`）と共通の効果音（`effects.js`）は、ビルドの仕組みがないので、各ゲームに写しを持たせています。元は `packages/sound/src/` で、写しを新しくするときは `node packages/sound/scripts/sync.mjs <名前>` で同期します（記録は各ゲームの `sound.lock.json`）
- 曲の検査（`npm test -w packages/sound`・`node packages/sound/tools/lint-songs.mjs`）は、曲を持つすべてのゲームの曲を読みます。曲を直したときも packages/sound のテストを流します
- 詳しくは `packages/sound/README.md`
