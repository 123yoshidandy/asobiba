/**
 * 2048 スライドのオンライン対戦の定義（netplay-kit）
 * 部屋の設定「対戦の形」で2つ
 *   race：同じ盤で得点を競う（solo-race-kit の共通の定義。今までの部屋もこれ）
 *   duel：置く側と動かす側に分かれる2人の対戦（public/js/duel.js）。サーバーが局面を進める
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { createSoloRaceDefinition } from '../../public/js/solo-race/solo-race-definition.js';
import adapter from '../../public/js/race-adapter.js';
import { createDuelRoom } from '../../public/js/duel-room.js';

export default createDuelRoom({ GameError, race: createSoloRaceDefinition({ GameError, adapter }) });
