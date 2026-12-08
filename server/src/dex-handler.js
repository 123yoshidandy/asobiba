/**
 * ポケモンいえるかな の共有図鑑の HTTP API（API Gateway の HTTP API から呼ばれる Lambda の入口。docs/shared-dex.md）
 * ビルド: npm run build:server（server/dist/dex-handler.mjs。template.yaml の Handler: dex-handler.handler）
 */

import { createDexHandler } from './dex.js';
import { DynamoDexStore } from './dex-store.js';

export const handler = createDexHandler({ store: new DynamoDexStore(process.env.DEX_TABLE_NAME) });
