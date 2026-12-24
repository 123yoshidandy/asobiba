/**
 * オンライン対戦の接続先
 * GAME はフォルダ名。配備先の URL は、サイトの直下の online-url.js に1か所だけ書く
 */

import { createServerUrlGetter } from './netplay/netplay-lobby.js';

export const GAME = 'culprit-cards';

export const getServerUrl = await createServerUrlGetter(GAME);
