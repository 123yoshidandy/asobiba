/**
 * オンライン対戦の接続先
 * GAME はフォルダ名。配備先の URL は、サイトの直下の online-url.js に1か所だけ書く（node scripts/set-online-url.mjs <wss://...>。手元では npm run dev:online のサーバーにつなぐ）
 * 空のあいだは、公開したページでは「オンラインで遊ぶ」を出さない
 */

import { createServerUrlGetter } from './netplay/netplay-lobby.js';

export const GAME = 'brass-birmingham';

// ?server= で接続先を変えられる。どの接続先にも ?game=brass-birmingham を付ける。つなぐ先がなければ null
export const getServerUrl = await createServerUrlGetter(GAME);
