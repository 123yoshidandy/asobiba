# template（見本）

このフォルダは、ゲームを1本だけで AWS に配備するときの**見本**です。この monorepo の本番ではありません。

- 本番のサーバー（全ゲームをまとめたもの）は、リポジトリ直下の `server/`（`server/template.yaml`）にあります
- 本番の配備の流れは `.github/workflows/deploy-server.yml` にあります
- ここの `template.yaml`・`deploy-server.yml` は、それらの写しではなく、別物です。直しても本番には効きません。同期もしません
- 前からの個別デプロイ用のゲームを作り直すときに、そのまま置いて使うためのものです
