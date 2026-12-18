/**
 * web-games の全ゲームのオンライン対戦を、1つの WebSocket の API・Lambda・テーブルで受け持つ入口（docs/server-merge.md）
 * ゲームは、つなぐときの URL で選ぶ：wss://<API>/prod?game=azul
 * 部屋の処理は全ゲームで1つ。接続のゲームは部屋を作るときの既定としてだけ使い、部屋の gameName が正になる
 * （部屋はゲームに縛られない。#34 の基盤再設計・段階1）
 * ビルド: npm run build:server（scripts/build-server.mjs。ゲームごとに別の chunk になり、つながったゲームだけを読み込む）
 *
 * 部屋に入る前に答える操作は、部屋の処理に渡す前に、ここで受ける（今は pokemon-card-game の共有デッキだけ）。
 * 共有デッキのコードは、共有デッキの操作が来たときに初めて読み込む
 */

import { createRouter } from 'netplay-kit/server/router.js';

// 共有デッキの操作（{"action":"getSharedDecks"} など）らしいか。読み込む前の安い見当（確かな判定は parseSharedDeckMessage）
const SHARED_DECK_HINT = /"(?:get|create|save|reset|delete)SharedDeck/;
export const looksLikeSharedDeckMessage = (event) =>
    event?.requestContext?.routeKey === '$default' && typeof event.body === 'string' && SHARED_DECK_HINT.test(event.body);

export function createServerHandler({
    loadGame = (name) => import(`../../games/${name}/server/src/game-definition.js`), // esbuild は、この形の import() を games/*/server/src/game-definition.js の全部としてまとめる（パスはこのファイルからの相対）
    loadSharedDecks = () => import('../../games/pokemon-card-game/server/src/shared-decks-handler.js'),
    ...routerOptions
} = {}) {
    const router = createRouter({ loadGame, ...routerOptions });
    let sharedDecks = null;
    return async (event) => {
        if (looksLikeSharedDeckMessage(event)) {
            sharedDecks ??= loadSharedDecks().then((module) => module.createSharedDeckEventHandler());
            const response = await (await sharedDecks)(event);
            if (response) return response;
        }
        return router(event);
    };
}

export const handler = createServerHandler();
