/**
 * 利用者ごとの記録の HTTP API（API Gateway の HTTP API から呼ばれる Lambda の入口。docs/user-stats.md）
 *   GET /stats?name=<名前> / POST /results（ローカル対戦の結果）
 *   GET /rooms（全ゲームの、ロビーで人を待っている部屋。部屋のテーブルの索引 OpenRooms を引く。入口のページが使う）
 *   GET /favorites?name=<名前> / PUT /favorites（入口のページのお気に入り。ログインした人のものをサーバーに置く）
 *   GET /history?name=<名前>&from&to&cursor&limit / GET /history/summary?name=<名前>&by=month|day（遊んだ履歴。HistoryTable）
 * オンライン対戦の結果は、対戦の Lambda（handler.js）が同じテーブルに書く
 * 記録を書けるゲームは games/ にあるものだけ（一覧 __GAME_NAMES__ は、束ねるときに scripts/build-server.mjs が入れる）
 * ビルド: npm run build:server（server/dist/stats-handler.mjs。template.yaml の Handler: stats-handler.handler）
 */

import { createStatsHandler } from 'netplay-kit/server/stats-handler.js';
import { DynamoStatsStore } from 'netplay-kit/server/dynamo-stats-store.js';
import { DynamoStore } from 'netplay-kit/server/dynamo-store.js';

export const handler = createStatsHandler({
    // 遊んだ履歴（GET /history・GET /history/summary）は HISTORY_TABLE_NAME のテーブル（docs/user-stats.md）
    store: new DynamoStatsStore(process.env.STATS_TABLE_NAME, undefined, { historyTableName: process.env.HISTORY_TABLE_NAME }),
    rooms: new DynamoStore(process.env.TABLE_NAME),
    knownGames: typeof __GAME_NAMES__ === 'undefined' ? null : __GAME_NAMES__
});
