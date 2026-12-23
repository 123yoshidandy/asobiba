# template

このフォルダの中身は、同期しません。

- `github-oidc.yaml`（スタック `netplay-github-oidc`）・`github-deploy.yaml`（スタック `web-games-github-deploy`）: 今の自動デプロイに使っている定義です（README の「GitHub Actions での自動デプロイ」）。`netplay-github-oidc` は消さないでください
- `template.yaml`: ゲームを1本だけで AWS に配備するときの**見本**です。本番のサーバー（全ゲームをまとめたもの）は、リポジトリ直下の `server/template.yaml` で、直しても本番には効きません
