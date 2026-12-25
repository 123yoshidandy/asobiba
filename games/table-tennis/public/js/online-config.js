/**
 * オンライン対戦の接続先
 * GAME はフォルダ名。配備先の URL は、サイトの直下の online-url.js に1か所だけ書く。空のあいだは「オンラインで遊ぶ」を出さない
 */

import { createServerUrlGetter } from './netplay/netplay-lobby.js';

export const GAME = 'table-tennis';

// ?server= で接続先を変えられる。つなぐ先がなければ null
export const getServerUrl = await createServerUrlGetter(GAME);
