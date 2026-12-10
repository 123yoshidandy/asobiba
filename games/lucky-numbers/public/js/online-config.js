/**
 * オンライン対戦の接続先
 * GAME はフォルダ名。配備先の URL は、サイトの直下の online-url.js に1か所だけ書く（node scripts/set-online-url.mjs <wss://...>。手元では npm run dev:online のサーバーにつなぐ）
 * 空のあいだは、公開したページでは「オンラインで遊ぶ」を出さない
 */

import { createServerUrlGetter } from './netplay/netplay-lobby.js';

export const GAME = 'lucky-numbers';

// ?server= で接続先を変えられる。手元（localhost）で開いたときはテスト用サーバーにつなぐ。どの接続先にも ?game=lucky-numbers を付ける
export const getServerUrl = await createServerUrlGetter(GAME);
