/**
 * オンライン対戦の接続先（全ゲームで共通。ここだけに書く）
 * まとめたサーバー（web-games-online）をデプロイしたら、出力された WebSocketUrl（?game= は付けない）を書く
 *   node scripts/set-online-url.mjs <wss://...>
 * 空のあいだは、公開したページでは「オンラインで遊ぶ」を出さない（手元では npm run dev:online のサーバーにつなぐ）
 * 記録の HTTP API（DEPLOYED_STATS_URL）には、出力された StatsApiUrl を書く（node scripts/set-online-url.mjs --stats <https://...>）
 * 空のあいだは、公開したページでは記録を送らない。読むのは js/netplay/user-stats.js
 *
 * scripts/build-site.mjs が、サイトの直下（_site/online-url.js）に写す。各ゲームは js/netplay/netplay-lobby.js の
 * loadDeployedServerUrl が読む。普通の <script> でも読めるように、export は使わない
 */
globalThis.DEPLOYED_SERVER_URL = 'wss://kuhds82pzk.execute-api.ap-northeast-1.amazonaws.com/prod';
globalThis.DEPLOYED_STATS_URL = 'https://2nbyr1nm21.execute-api.ap-northeast-1.amazonaws.com';
