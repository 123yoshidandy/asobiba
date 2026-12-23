/**
 * 共有図鑑の API の場所
 * 共有図鑑（server/src/dex.js）は、記録の API（web-games-online の HTTP API。StatsApiUrl）に同じく載っているので、場所も同じにする
 * （user-stats.js の resolveStatsUrl：?stats= で変えられる。localhost で開くと npm run dev:online の http://localhost:8787。なければ null）
 * オンラインの部屋（netplay の WebSocket）は使わないので、ほかのゲームの online-config.js（DEPLOYED_SERVER_URL）は持たない。日をまたいで埋める図鑑なので、みんなで埋める共有図鑑（1つだけ）にした（#60）
 */

import { resolveStatsUrl } from './netplay/user-stats.js';

export const GAME = 'pokemon-ierukana';

export const getDexApiUrl = () => resolveStatsUrl();
