// オンライン対戦の接続先
import { createServerUrlGetter } from './netplay/netplay-lobby.js';

export const GAME = 'union-arena';
export const getServerUrl = await createServerUrlGetter(GAME);
