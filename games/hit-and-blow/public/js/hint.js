/**
 * ヒント：今の席が打てる操作を1つ選ぶ（手は打たず、記録にも入れない）
 * 「1回だけ嘘」では、どれか1つの答えは嘘かもしれないとみなす
 * 回答側には、これまでのヒントと矛盾しない並び（答えが何であっても、いまの時点で正解でありうるもの）を選ぶ。答えは見ない
 * 出題側には、決めていない並びのひとつを出す。選び方は、シードと操作の数から決まる（同じ局面なら同じ手）
 */

import { allCodes, fitsHistory, randomCode } from './game.js';
import { createRandom } from './random.js';

export function suggest(game, seat) {
    if (game.isOver || game.current !== seat) return null;
    const random = createRandom((game.seed + game.commands.length * 7919 + 1) >>> 0);
    if (game.phase === 'setCode') return { type: 'setCode', code: randomCode(game.config, random) };
    const candidates = allCodes(game.config).filter(code => fitsHistory(code, game.leg.guesses, game.lie));
    if (candidates.length === 0) return null;
    return { type: 'guess', code: candidates[Math.floor(random() * candidates.length)] };
}
