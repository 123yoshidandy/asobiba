/**
 * 共有デッキの操作（shared-decks.js）を、WebSocket のイベントから受けて答える部分
 * 部屋の処理に渡す前に呼ぶ。共有デッキの操作でなければ null を返す（呼び出し側が部屋の処理に渡す）
 * まとめたサーバー（server/src/handler.js）が、$default のメッセージごとに呼ぶ（docs/server-merge.md）
 */

import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { createSharedDecks, parseSharedDeckMessage } from './shared-decks.js';
import { DynamoSharedDeckStore } from './shared-deck-store.js';

const clients = new Map(); // 送信用のクライアント（Lambda の呼び出しをまたいで使い回す）

function defaultSend({ domainName, stage, connectionId }, message) {
    const endpoint = `https://${domainName}/${stage}`;
    if (!clients.has(endpoint)) clients.set(endpoint, new ApiGatewayManagementApiClient({ endpoint }));
    return clients.get(endpoint).send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: JSON.stringify(message) }));
}

// store・send は、テストで差し替える。省略すると DynamoDB（TABLE_NAME）と API Gateway の送信
export function createSharedDeckEventHandler({ store, send = defaultSend } = {}) {
    let handle = null;
    return async function handleEvent(event) {
        const message = event.requestContext?.routeKey === '$default' ? parseSharedDeckMessage(event.body) : null;
        if (!message) return null;
        handle ??= createSharedDecks(store ?? new DynamoSharedDeckStore(process.env.TABLE_NAME));
        await send(event.requestContext, await handle(message));
        return { statusCode: 200 };
    };
}
