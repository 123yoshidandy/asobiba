/**
 * 1つの WebSocket の API・Lambda・テーブルで、複数のゲームのオンライン対戦を受け持つ入口（docs/server-merge.md）
 * ゲームは、つなぐときの URL で選ぶ：wss://<API>/prod?game=azul
 *   $connect で game を確かめ（知らない名前なら 400 で断る）、接続ごとに GAME#接続ID に記録する
 *   それ以降のメッセージと $disconnect は、記録したゲームの名前と一緒に、統一の handler（createUnifiedHandler）に渡す
 * 接続のゲームは「部屋を作るときの既定のゲーム」としてだけ使う。部屋に入ったあとは、部屋の gameName が正になる
 * （部屋はゲームに縛られない。#34 の基盤再設計・段階1）
 *
 * 使い方（web-games の server/src/handler.js）:
 *   import { createRouter } from 'netplay-kit/server/router.js';
 *   export const handler = createRouter({ loadGame: (name) => import(`../../games/${name}/server/src/game-definition.js`) });
 * loadGame(name) は、そのゲームの定義（か、定義を default で export するモジュール）を返す。なければ null を返すか、例外を投げる
 * 使うゲームだけを読み込むので、ゲームが増えてもコールドスタートは重くならない
 */

import { DynamoStore } from './dynamo-store.js';
import { isGameName, unwrapModule } from './game-name.js';
import { createUnifiedHandler } from './handler.js';

const MAX_CACHED_CONNECTIONS = 1000;
const DEFAULT_TTL_SECONDS = 2 * 24 * 60 * 60; // 接続の記録を残す長さ（API Gateway の接続は2時間で必ず切れるので、十分に長い）

export function createRouter({
    loadGame,
    handler = null,
    tableName = process.env.TABLE_NAME,
    store = null,
    ttlSeconds = DEFAULT_TTL_SECONDS,
    now = () => Date.now(),
    log = (entry) => console.log(JSON.stringify(entry))
}) {
    // 以下は Lambda の呼び出しをまたいで使い回す
    const definitions = new Map();  // ゲームの名前 → 定義の Promise（$connect で確かめるため。知らない名前は覚えない）
    const connections = new Map();  // 接続ID → ゲームの名前
    const storeOf = () => (store ??= new DynamoStore(tableName));
    const unified = handler ?? createUnifiedHandler({ loadGame, tableName, store: storeOf() });

    const definitionOf = (name) => {
        if (!isGameName(name)) return Promise.resolve(null);
        if (!definitions.has(name)) {
            definitions.set(name, Promise.resolve()
                .then(() => loadGame(name))
                .then(unwrapModule)
                .catch(() => null)
                // 知らない名前・読み込めなかった名前は覚えない（?game= を変えてつなぐだけで増えないように。一時的な失敗も次に読み直す）
                .then((definition) => {
                    if (!definition) definitions.delete(name);
                    return definition;
                }));
        }
        return definitions.get(name);
    };

    const remember = (connectionId, name) => {
        if (connections.size >= MAX_CACHED_CONNECTIONS) connections.clear(); // 切断が別の Lambda に届くと消えないので、上限を超えたら捨てる（保存先から読み直せる）
        connections.set(connectionId, name);
    };

    const gameOf = async (connectionId) => {
        if (connections.has(connectionId)) return connections.get(connectionId);
        const record = await storeOf().getConnectionGame(connectionId);
        if (record?.game) remember(connectionId, record.game);
        return record?.game ?? null;
    };

    return async (event) => {
        const { routeKey, connectionId } = event.requestContext;

        if (routeKey === '$connect') {
            const name = event.queryStringParameters?.game;
            const definition = await definitionOf(name);
            if (!definition) {
                log({ event: 'unknown_game', game: String(name ?? '').slice(0, 64), connectionId });
                return { statusCode: 400 };
            }
            await storeOf().putConnectionGame(connectionId, name, Math.floor(now() / 1000) + ttlSeconds);
            remember(connectionId, name);
            return unified(event, name);
        }

        const name = await gameOf(connectionId);
        if (routeKey === '$disconnect') {
            const result = await unified(event, name);
            connections.delete(connectionId);
            await storeOf().deleteConnectionGame(connectionId);
            return result;
        }
        if (!name) {
            log({ event: 'no_game_for_connection', connectionId });
            return { statusCode: 400 };
        }
        return unified(event, name);
    };
}
