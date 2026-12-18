/**
 * API Gateway（WebSocket）から呼ばれる Lambda の入口（ゲーム単体のデプロイ用。部屋の仕組みは netplay-kit の共通部品）
 * 共有デッキの操作（shared-decks.js）だけは、部屋の処理に渡す前にここで答える
 * まとめたサーバー（server/src/handler.js）は、このファイルを読まない。同じ処理を shared-decks-handler.js から呼ぶ
 */

import { createHandler } from 'netplay-kit/server/handler.js';
import game from './game-definition.js';
import { createSharedDeckEventHandler } from './shared-decks-handler.js';

const roomHandler = createHandler(game, { keyPrefix: 'pokemon-card-game' });
const sharedDeckHandler = createSharedDeckEventHandler();

export const handler = async (event) => (await sharedDeckHandler(event)) ?? roomHandler(event);
