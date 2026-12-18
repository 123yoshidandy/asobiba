/**
 * 手元でオンライン対戦を試すための WebSocket サーバー（AWS と同じ部屋の処理を、保存先をメモリにして動かす）
 *
 * 使い方（各ゲームの server/dev-server.js）:
 *   import { startDevServer } from './netplay/dev-server.js';
 *   import game from './src/game-definition.js';
 *   startDevServer(game);
 * npm run dev:server で起動し、画面は別に python3 -m http.server などで配信する
 *
 * 複数のゲームを1つのサーバーで動かすとき（web-games の npm run dev:online）:
 *   startMultiDevServer({ load: (name) => そのゲームの定義（なければ null） });
 *   画面は ws://localhost:8787?game=<ゲームの名前> につなぐ。AWS の router.js と同じく、ゲームは接続の URL で選ぶ
 *   部屋の処理は全ゲームで1つ（部屋はゲームに縛られず、部屋の gameName が正。#34 の基盤再設計・段階1）
 *   同じポートの HTTP で、利用者ごとの記録の API（stats-handler.js の GET /stats・POST /results）と、
 *   全ゲームの待っている部屋の一覧（GET /rooms）も受け持つ（保存先はメモリ）
 *   対戦が終わると、AWS と同じく人の席の結果を記録する（stats.js）
 */

import http from 'node:http';
import { WebSocketServer } from 'ws';
import { RoomService } from './room-service.js';
import { MemoryStore } from './memory-store.js';
import { fitMessage } from './message-size.js';
import { isGameName } from './game-name.js';
import { MemoryStatsStore, createMatchRecorder } from './stats.js';
import { createStatsHandler } from './stats-handler.js';

// HTTP の要求を、API Gateway の HTTP API（ペイロード 2.0）と同じ形の event にして、記録の API に渡す
function serveStats(statsHandler) {
    return (request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        let body = '';
        request.on('data', (chunk) => { body += chunk; });
        request.on('end', async () => {
            const result = await statsHandler({
                rawPath: url.pathname,
                queryStringParameters: Object.fromEntries(url.searchParams),
                requestContext: { http: { method: request.method, sourceIp: request.socket?.remoteAddress } },
                body,
                isBase64Encoded: false
            });
            response.writeHead(result.statusCode, result.headers).end(result.body);
        });
    };
}

export function startDevServer(game, { port = Number(process.env.PORT ?? 8787), log = console.log } = {}) {
    const sockets = new Map();
    let connectionCount = 0;

    const service = new RoomService({
        loadGame: () => game,
        defaultGame: 'local',
        store: new MemoryStore(),
        send: async (connectionId, message) => {
            const socket = sockets.get(connectionId);
            if (!socket || socket.readyState !== socket.OPEN) throw new Error('接続が切れています');
            socket.send(JSON.stringify(fitMessage(message).message));
        }
    });

    const server = new WebSocketServer({ port });
    server.on('connection', (socket) => {
        const connectionId = `local-${++connectionCount}`;
        sockets.set(connectionId, socket);

        socket.on('message', (data) => {
            service.handleRaw(connectionId, String(data)).catch(error => console.error(error));
        });
        socket.on('close', () => {
            sockets.delete(connectionId);
            service.disconnect(connectionId).catch(error => console.error(error));
        });
    });

    log(`オンライン対戦のテスト用サーバー: ws://localhost:${port}`);
    // 止めるときは、残っている接続も切る
    const close = () => new Promise(resolve => {
        server.clients.forEach(socket => socket.terminate());
        server.close(resolve);
    });
    return { server, service, close };
}

// 複数のゲームを受け持つ（?game= で選ぶ）。部屋の処理は全ゲームで1つ、保存先も1つの場所を共有する
// （AWS で1つの Lambda・テーブルにまとめた形と同じ。部屋のキーはゲームに縛られず、部屋の gameName が正）
export function startMultiDevServer({ load, port = Number(process.env.PORT ?? 8787), log = console.log, stats = new MemoryStatsStore() } = {}) {
    const sockets = new Map();
    const shared = new MemoryStore();
    let connectionCount = 0;
    const recorders = new Map(); // ゲームの名前 → 対戦の記録（なければ null）

    const send = async (connectionId, message) => {
        const socket = sockets.get(connectionId);
        if (!socket || socket.readyState !== socket.OPEN) throw new Error('接続が切れています');
        socket.send(JSON.stringify(fitMessage(message).message));
    };
    // 対戦の記録は、部屋の gameName のゲームのものとして付ける（AWS と同じ）
    const onMatchEnd = async ({ room, game }) => {
        const name = room.gameName;
        if (!name) return;
        if (!recorders.has(name)) {
            const definition = await service.definitionOf(name);
            recorders.set(name, definition
                ? createMatchRecorder({ gameName: name, definition, store: stats, log: (entry) => log(JSON.stringify(entry)) })
                : null);
        }
        const recorder = recorders.get(name);
        if (recorder) await recorder({ room, game });
    };
    const service = new RoomService({ loadGame: load, store: shared, send, onMatchEnd });

    // GET /rooms は、全ゲームが共有する部屋の保存場所から読む（AWS では索引 OpenRooms を引く）
    const web = http.createServer(serveStats(createStatsHandler({ store: stats, rooms: shared, log: (entry) => log(JSON.stringify(entry)) })));
    const server = new WebSocketServer({ server: web });
    web.listen(port);
    server.on('connection', (socket, request) => {
        const name = new URL(request.url ?? '/', 'http://localhost').searchParams.get('game');
        const connectionId = `local-${++connectionCount}`;
        // ゲームの定義を読み終える前に届いたメッセージも、読み終えてから順に渡す（読み込みはゲームごとに1回だけ）
        const ready = isGameName(name) ? service.definitionOf(name) : Promise.resolve(null);
        sockets.set(connectionId, socket);

        socket.on('message', (data) => {
            ready.then(definition => (definition ? service.handleRaw(connectionId, String(data), { game: name }) : null)).catch(error => console.error(error));
        });
        socket.on('close', () => {
            sockets.delete(connectionId);
            ready.then(definition => (definition ? service.disconnect(connectionId, { game: name }) : null)).catch(error => console.error(error));
        });
        ready.then(definition => {
            if (definition) return;
            sockets.delete(connectionId);
            socket.close(4004, 'unknown game');
        });
    });

    log(`オンライン対戦のテスト用サーバー（全ゲーム）: ws://localhost:${port}?game=<ゲームの名前>`);
    log(`利用者ごとの記録の API: http://localhost:${port}/stats?name=<名前>（保存先はメモリ）`);
    const close = () => new Promise(resolve => {
        server.clients.forEach(socket => socket.terminate());
        server.close(() => web.close(() => resolve()));
        web.closeAllConnections?.();
    });
    return { server, web, service, store: shared, stats, close };
}
