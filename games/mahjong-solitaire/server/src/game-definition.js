/**
 * 麻雀ソリティアのオンライン対戦の定義（netplay-kit）
 * 部屋の設定「対戦の形」で2つ
 *   race：同じ盤で上がりの早さを競う（solo-race-kit の共通の定義。今までの部屋もこれ）
 *   duel：1つの山から2人が交互に取る（public/js/duel.js）。サーバーが局面を進め、見えない牌とシードは送らない
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { createSoloRaceDefinition } from '../../public/js/solo-race/solo-race-definition.js';
import adapter from '../../public/js/race-adapter.js';
import { createDuelRoom } from '../../public/js/duel-room.js';

export default createDuelRoom({ GameError, race: createSoloRaceDefinition({ GameError, adapter }) });
