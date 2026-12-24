/**
 * 数字の組消しのオンライン対戦（同じ数字の並びを早く消すを競う）の定義（netplay-kit）
 * 中身は solo-race-kit の共通の定義（public/js/solo-race/solo-race-definition.js）で、このゲームのつなぎは public/js/race-adapter.js
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { createSoloRaceDefinition } from '../../public/js/solo-race/solo-race-definition.js';
import adapter from '../../public/js/race-adapter.js';

export default createSoloRaceDefinition({ GameError, adapter });
