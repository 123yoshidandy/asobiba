/**
 * API Gateway（WebSocket）から呼ばれる Lambda の入口を作る
 * $connect は受け付けるだけ、$disconnect で切断を片付け、それ以外のメッセージは部屋の処理に渡す
 *
 * 使い方（各ゲームの server/src/handler.js。1つのゲームだけを受け持つ形）:
 *   import { createHandler } from '../netplay/handler.js';
 *   import game from './game-definition.js';
 *   export const handler = createHandler(game);
 * web-games の1つのスタックにまとめるときは createUnifiedHandler を使う（router.js が接続のゲームを渡す）:
 *   export const handler = createUnifiedHandler({ loadGame: (name) => import(`../../games/${name}/server/src/game-definition.js`) });
 * 部屋のキーは全ゲーム共通（ROOM#部屋番号）で、ゲームの名前は部屋の gameName に持つ（#34 の基盤再設計・段階1）
 * 環境変数 STATS_TABLE_NAME（利用者ごとの記録のテーブル）があれば、対戦が終わるたびに、人の席の結果を記録する
 * （stats.js。ゲームの定義の result があればそれを使う。記録するゲームは部屋の gameName で決める）
 */

import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { RoomService, RateLimiter } from './room-service.js';
import { DynamoStore } from './dynamo-store.js';
import { DynamoStatsStore } from './dynamo-stats-store.js';
import { createMatchRecorder } from './stats.js';
import { unwrapModule } from './game-name.js';
import { fitMessage, HARD_LIMIT_BYTES } from './message-size.js';

const SEND_RETRY_DELAYS_MS = [100, 300, 900]; // 送信が 429 で断られたときに、送り直すまで待つ時間

// API Gateway への送信（送信用クライアントは Lambda の呼び出しをまたいで使い回す）
// API Gateway に多すぎると断られたら（429）、間を空けて送り直す
// 送れなかったら、CloudWatch のログに1行残す（切れた接続の GoneException も、古い接続に送っていないかの手がかりになる）
function createSend(clients, { domainName, stage }) {
    const endpoint = `https://${domainName}/${stage}`;
    if (!clients.has(endpoint)) {
        clients.set(endpoint, new ApiGatewayManagementApiClient({ endpoint }));
    }
    const client = clients.get(endpoint);
    return async (connectionId, original) => {
        let message = original;
        // 大きすぎるビューは、出来事の古い側を捨てて収める（API Gateway の上限は 128KB。超えると送れず、画面が止まる）
        const fitted = fitMessage(message);
        if (fitted.shrunk) {
            console.log(JSON.stringify({ event: 'send_shrunk', connectionId, type: message.type, version: message.version, bytes: fitted.bytes }));
            message = fitted.message;
        }
        for (let attempt = 0, retriedSmaller = false; ; attempt++) {
            try {
                await client.send(new PostToConnectionCommand({
                    ConnectionId: connectionId,
                    Data: JSON.stringify(message)
                }));
                return;
            } catch (error) {
                // 上限（413）で断られたら、出来事を最新の1件だけにして、1回だけ送り直す
                const tooLarge = error.name === 'PayloadTooLargeException' || error.$metadata?.httpStatusCode === 413;
                if (tooLarge && !retriedSmaller) {
                    retriedSmaller = true;
                    const smaller = fitMessage(message, HARD_LIMIT_BYTES / 4);
                    console.log(JSON.stringify({ event: 'send_too_large', connectionId, type: message.type, version: message.version, shrunk: smaller.shrunk, bytes: smaller.bytes }));
                    if (smaller.shrunk) {
                        message = smaller.message;
                        continue;
                    }
                }
                const throttled = error.name === 'TooManyRequestsException' || error.$metadata?.httpStatusCode === 429;
                if (throttled && attempt < SEND_RETRY_DELAYS_MS.length) {
                    await new Promise(resolve => setTimeout(resolve, SEND_RETRY_DELAYS_MS[attempt]));
                    continue;
                }
                console.log(JSON.stringify({
                    event: 'send_failed', connectionId, type: message.type, version: message.version,
                    error: error.name, status: error.$metadata?.httpStatusCode, attempts: attempt + 1
                }));
                throw error;
            }
        }
    };
}

// event を部屋の処理に渡す（gameName は、その接続がつないだゲーム。createUnifiedHandler では router が渡す）
function dispatch(createService) {
    return async (event, gameName = null) => {
        const { routeKey, connectionId } = event.requestContext;
        const service = createService(event.requestContext);

        if (routeKey === '$connect') {
            return { statusCode: 200 };
        }
        if (routeKey === '$disconnect') {
            await service.disconnect(connectionId, { game: gameName });
            return { statusCode: 200 };
        }
        await service.handleRaw(connectionId, event.body ?? '', { game: gameName });
        return { statusCode: 200 };
    };
}

// 1つのゲームだけを受け持つ入口（ゲームごとの handler.js 用）
// keyPrefix（ゲームの名前）を渡すと、部屋のキーを ROOM#ゲーム#部屋番号 にし（まとめた形への移行前の置き場所）、
// 対戦の記録もそのゲームのものとして付ける。渡さなければ、部屋の gameName は 'local' になる
export function createHandler(game, {
    tableName = process.env.TABLE_NAME, keyPrefix = '',
    statsTableName = process.env.STATS_TABLE_NAME, statsStore = null,
    historyTableName = process.env.HISTORY_TABLE_NAME, resultTableName = process.env.RESULT_TABLE_NAME
} = {}) {
    // 以下は Lambda の呼び出しをまたいで使い回す
    const store = new DynamoStore(tableName, undefined, { keyPrefix });
    const stats = statsStore ?? (statsTableName && keyPrefix ? new DynamoStatsStore(statsTableName, undefined, { historyTableName, resultTableName }) : null);
    const onMatchEnd = stats && keyPrefix ? createMatchRecorder({ gameName: keyPrefix, definition: game, store: stats }) : null;
    const clients = new Map();          // 送信用のクライアント
    const connectionCache = new Map();  // 接続→部屋番号
    const limiter = new RateLimiter({ perSecond: game.messagesPerSecond ?? 10, burst: game.messagesBurst ?? 20 });
    const gameName = keyPrefix || 'local';

    const createService = (requestContext) => new RoomService({
        loadGame: () => game, defaultGame: gameName,
        store, send: createSend(clients, requestContext), connectionCache, limiter, onMatchEnd
    });

    return dispatch(createService);
}

// 全ゲームを1つの部屋の処理で受け持つ入口（web-games のまとめたスタック用）
// loadGame(name) は、そのゲームの定義（なければ null）を返す。使うゲームだけを読み込むので、コールドスタートは重くならない
// 接続のゲームは router が $connect の ?game= から決めて渡す。部屋を作るときの既定のゲームとしてだけ使い、
// 部屋に入ったあとは部屋の gameName が正になる（部屋はゲームに縛られない）
export function createUnifiedHandler({
    loadGame,
    tableName = process.env.TABLE_NAME, store = null,
    statsTableName = process.env.STATS_TABLE_NAME, statsStore = null,
    historyTableName = process.env.HISTORY_TABLE_NAME, resultTableName = process.env.RESULT_TABLE_NAME
} = {}) {
    // 以下は Lambda の呼び出しをまたいで使い回す
    // 遊んだ履歴（play-history.js）は HISTORY_TABLE_NAME があれば、数を足したあとに書く
    const roomStore = store ?? new DynamoStore(tableName);
    const stats = statsStore ?? (statsTableName ? new DynamoStatsStore(statsTableName, undefined, { historyTableName, resultTableName }) : null);
    const clients = new Map();          // 送信用のクライアント
    const connectionCache = new Map();  // 接続→部屋番号
    const definitionCache = new Map();  // ゲームの名前→定義（RoomService と共有する）
    const limiters = new Map();         // ゲームの名前→送信回数の制限（呼び出しをまたいで共有しないと、毎回満杯から始まり効かない）
    const createLog = new Map();        // 接続→部屋を作った時刻（create の回数の上限。呼び出しをまたいで共有する）
    const recorders = new Map();        // ゲームの名前→対戦の記録（なければ null）の Promise

    // 対戦の記録は、部屋の gameName のゲームのものとして付ける（段階1では接続のゲームと必ず一致する）
    const recorderOf = (name) => {
        if (!stats || !name) return Promise.resolve(null);
        if (!recorders.has(name)) {
            recorders.set(name, Promise.resolve()
                .then(() => loadGame(name))
                .catch(() => null)
                .then(loaded => {
                    const definition = unwrapModule(loaded);
                    return definition ? createMatchRecorder({ gameName: name, definition, store: stats }) : null;
                }));
        }
        return recorders.get(name);
    };
    const onMatchEnd = stats
        ? async ({ room, game }) => {
            const recorder = await recorderOf(room.gameName);
            if (recorder) await recorder({ room, game });
        }
        : null;

    const createService = (requestContext) => new RoomService({
        loadGame, store: roomStore, send: createSend(clients, requestContext),
        connectionCache, definitionCache, limiters, createLog, onMatchEnd
    });

    return dispatch(createService);
}
