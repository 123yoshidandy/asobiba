# GitHub のアカウントなしで要望・不具合を送る（Issue #47）

フォーム（`/feedback/`）から送った内容を、すぐには Issue にせず、いったん DynamoDB に置く。定期実行の GitHub Actions が、溜まった分を Issue にする（日本時間の 8時と20時の1日2回。cron は UTC で `0 11,23 * * *`。GitHub の cron は保証されず遅れることがある。急ぐときは Actions から手で動かす）。

```
ページ /feedback/ ──POST /feedback──▶ FeedbackFunction ──▶ FeedbackTable（status: pending）
                                                                  ▲  │ 定期実行
                      feedback-to-issues.yml（OIDC）──scan・done──┘  ▼
                                                  GITHUB_TOKEN で Issue を作る
```

## 部品

| 何 | どこ |
| --- | --- |
| 受け付け（検証・上限・二度押し・ハニーポット） | `server/src/feedback.js`（入口は `feedback-handler.js`、保存は `feedback-store.js`） |
| 受け付けのリソース | `server/template.yaml`：`FeedbackTable`・`FeedbackFunction`・`POST /feedback`（記録と同じ HTTP API `StatsApi`。CORS も同じ） |
| ページ | `scripts/feedback/`（`page.mjs` が HTML を作り、`build-site.mjs` が `_site/feedback/` に置く。`client.js` は送信の JS） |
| Issue にする処理 | `scripts/feedback-to-issues.mjs` と `.github/workflows/feedback-to-issues.yml` |
| GitHub 用のロール | `server/feedback-sync-role.yaml`（`web-games-feedback-sync`） |

## 決めたこと

- **テーブルは新しく作る**（`StatsTable` は使わない）：記録は消えない大事なデータで、GitHub Actions に読ませたくない。受け付けのテーブルなら、読む権限をこのテーブルだけに絞れ、30日の TTL で溜まらない。`Scan` で読むが、1日1000件までなので小さい
- **関数も別**（`FeedbackFunction`）：書く権限（PutItem・UpdateItem）だけを持ち、読めない
- **キー**：`FEEDBACK#<時刻13桁>-<乱数>`（受け付けの内容。時刻順）・`FBRATE#<日>#<IPの印>`（IP を日ごとに hash した印。全体は `#all`）・`FBDUP#<内容の hash>`（二度押し。1日）
- **上限**：1つの IP は1日100件、全体は1日1000件（超えたら 429。#74 で、5件・100件から緩めた）。API Gateway のルートにも、毎秒1・瞬間3の上限（`FeedbackThrottling*`）
- **入力**：タイトル100文字（1行）・本文4000文字。制御文字と、向きを変える・ゼロ幅の文字を取り除く。`website` の欄（人には見えない）に入っていたら、受け付けたふりをして捨てる
- **Issue**：タイトルは `[ゲーム名] タイトル`（ゲームがなければタイトルだけ。#133 で【要望・不具合】の接頭辞をやめた）。フォーム由来の Issue には `user-feedback` ラベルを付け（#124。製作者の名前のものを除く。下の #176）、種別が「要望」なら `enhancement`、「不具合」なら `bug` も付ける（その他は `user-feedback` のみ）。ラベルが無ければ、スクリプトが先に作る（enhancement・bug は GitHub の標準の色・説明）。本文の末尾に、種別・ゲーム・「フォームから（GitHub のアカウントなし）」を書く。`@名前` は通知が飛ばないよう無害にする。AI のことは書かない
- **製作者と他者の区別（#176）**：ページは入力欄を増やさず、端末に保存してある表示名（ログイン・ロビーと共通の `netplay.name`。12文字まで）を `name` として送る。サーバーは `name` を保存するだけ（個人情報ではなく、利用者が自分で付けた名前）。Issue にするとき、`name` が製作者の名前（`scripts/feedback-to-issues.mjs` の定数 `OWNER_NAME` = 「かずき」。**決め打ちはここ1か所**。全角半角・前後の空白は揃えて比べる）なら、ラベルを付けない（種別の `bug`・`enhancement` だけ。通常の Issue と同じ扱いで、基本的にすべて対応する）。それ以外（名前なしを含む）はラベル `user-feedback`（ユーザーからの声。必ずしも対応する必要はない）を付け、名前があれば本文末尾に「送信者」として書く。ラベルは `ensureLabel` が無ければ作る（`LABEL_DEFS`）。名前は端末の自己申告なので、なりすましは防がない（製作者の意向）。名前を変えるときは `OWNER_NAME` を直す
- **ページの入力欄**：対象（`?game=` でゲームから開いたときだけ「このゲーム（ゲーム名）／全般」の2択で、既定はこのゲーム。一覧など `?game=` がないときは欄を出さず、全般として送る。全般は `game` なしで送る。#131）・種別・タイトル・本文。連絡先の欄と、GitHub の Issue になることの説明・「GitHub で直接書く」のリンクは置かない（#71〜#73）。サーバーは連絡先を受け取らない（送られても捨て、Issue にも書かない）
- **入口**：各ゲームのボタン（下）と、一覧のページの右上の「要望・不具合」（#65）。どちらも `a.feedback-link` で、押すと packages/pwa の `pwa.js`（一覧のページも `portal/pwa.js` として読む）が、画面を移らずにダイアログ（iframe。`?embed=1`）で開く（#120・#127）
- **Issue にしたあと**：項目を `status: done`・`issueNumber` にして、7日で消える。Issue を作ってから done にするまでに失敗すると、次の回にもう一度 Issue になる（まれ。重複は手で閉じる）
- **1回の上限**：20件。1件の失敗でほかは止めない（失敗した件は pending のまま、次の回に回る。終了コードは 1）

## 準備（AWS・GitHub。ユーザーが行う）

1. **デプロイ**：`server/template.yaml` が変わるので、main への push（`deploy-server.yml`）か `npm run deploy:server` で、スタック `web-games-online` を更新する。デプロイ用のロール `web-games-cfn-deploy` は、`web-games-online-*` の名前のテーブル・関数・ロールを作れるので、**IAM の変更はいらない**
2. **GitHub 用のロールを作る**（`web-games-feedback-sync`。main ブランチだけが入れる。読むのは `web-games-online-FeedbackTable-*` だけ）
3. **GitHub に Secret と変数を入れる**：`AWS_FEEDBACK_ROLE_ARN`（Secret）と `FEEDBACK_TABLE_NAME`（変数）。入るまで、ワークフローは何もせず終わる

```sh
# 1（AWS の認証は、環境変数 AWS_PROFILE などで指定する）
cd /Users/kazuki.yoshida/MyProjects/asobiba && \
  npm run deploy:server

# 2
aws cloudformation deploy \
  --profile <プロフィール> \
  --region ap-northeast-1 \
  --stack-name web-games-feedback-sync \
  --template-file server/feedback-sync-role.yaml \
  --capabilities CAPABILITY_NAMED_IAM

# 3
role=$(aws cloudformation describe-stacks \
  --profile <プロフィール> --region ap-northeast-1 \
  --stack-name web-games-feedback-sync \
  --query 'Stacks[0].Outputs[?OutputKey==`RoleArn`].OutputValue' \
  --output text)
table=$(aws cloudformation describe-stacks \
  --profile <プロフィール> --region ap-northeast-1 \
  --stack-name web-games-online \
  --query 'Stacks[0].Outputs[?OutputKey==`FeedbackTableName`].OutputValue' \
  --output text)
gh secret set AWS_FEEDBACK_ROLE_ARN --repo 123yoshidandy/asobiba --body "$role"
gh variable set FEEDBACK_TABLE_NAME --repo 123yoshidandy/asobiba --body "$table"
```

動作確認：ページから1件送り、Actions の「Feedback to Issues」を `dry-run: true` で手動で動かすと、作るはずの Issue がログに出る。`false` で動かすと、実際に作る。

## ゲームの「要望・不具合」ボタン

各ゲームの `public/index.html` に、このページへの `<a class="… feedback-link" href="../feedback/?game=<フォルダ名>" target="_blank" rel="noopener">` が1つずつ書いてある（共通の部品ではない）。ゲームは `/asobiba/<フォルダ名>/`、ページは `/asobiba/feedback/` に置かれるので、`../feedback/` で届く。押すと、packages/pwa の `pwa.js` が拾って、ページを移らずに**ゲームの上のダイアログ**（iframe に `?embed=1` つきのページ。見出しと戻るリンクは省き、送れたら自動で閉じる）で開く（#120）。`pwa.js` が読めないとき・修飾キー付きのクリックは、これまでどおり新しいタブ。例外は2つ：

- **panel-de-pon**：プレイ中のメニューを `public/js/renderer.js` で作るので、リンクもそこに書く
- **mine-blocks**：トップ画面とプレイ中の2つのボタンから、`public/js/feedback.js` が `Pwa.openFeedback('../feedback/?game=mine-blocks')` でダイアログに開く（なければ `window.open`）（前は、書いた内容を入れて GitHub の Issue 作成画面を開く独自のフォームだった。外した）

`scripts/standards.mjs` の feedback の検査（docs/standards.md の11番）は、HTML・JS に `../feedback/?game=<フォルダ名>` があるかを見る。