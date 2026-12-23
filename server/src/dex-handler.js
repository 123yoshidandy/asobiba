/**
 * ポケモンいえるかな の共有図鑑の HTTP API（API Gateway の HTTP API から呼ばれる Lambda の入口。docs/shared-dex.md）
 * ビルド: npm run build:server（server/dist/dex-handler.mjs。template.yaml の Handler: dex-handler.handler）
 */

import { createDexHandler, SHARED_CODE } from './dex.js';
import { DynamoDexStore } from './dex-store.js';

export const handler = createDexHandler({
    store: new DynamoDexStore(process.env.DEX_TABLE_NAME),
    // 図鑑の項目の名前（DEX#<code>）。環境変数 DEX_SHARED_CODE で、すでにある項目（例 042）をそのまま使うように替えられる
    code: process.env.DEX_SHARED_CODE || SHARED_CODE
});
