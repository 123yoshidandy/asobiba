/**
 * 色水そろえのオンライン対戦（早解きレース）の定義（netplay-kit）
 * 中身は puzzle-kit の共通の定義（public/js/race-definition.js）で、このゲームの種類（public/js/game.js）の問題を N 問、全員で解く
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { createRaceDefinition } from '../../public/js/race-definition.js';

const base = createRaceDefinition({ GameError });

// CPU の手数は、全部の色が分かっている最短の手順で数える。下の色が見えない問題は、人は試しながら解くので、CPU の時間も延ばす
export const HIDDEN_CPU_FACTOR = 1.6;
// first 番目の問題から後ろの、解き終わる時刻の間隔を延ばす（from：その問題を解き始める時刻）
function slowDown(game, player, first, from) {
    let before = from;
    let at = from;
    for (let i = first; i < game.puzzles.length; i++) {
        const gap = player.solvedAt[i] - before;
        before = player.solvedAt[i];
        at += Math.round(gap * (game.puzzles[i].puzzle.variant === 'hidden' ? HIDDEN_CPU_FACTOR : 1));
        player.solvedAt[i] = at;
    }
}

export default {
    ...base,
    create(args) {
        const game = base.create(args);
        game.players.forEach(player => { if (player.isCPU) slowDown(game, player, 0, 0); });
        return game;
    },
    onPlayerGone(ctx, gone) {
        const player = ctx.game.players[gone.seat];
        const first = player && !player.isCPU ? player.solvedAt.indexOf(null) : -1;
        const result = base.onPlayerGone(ctx, gone);
        if (first >= 0 && player.isCPU) {
            const from = Math.max(0, ctx.now() - ctx.game.startAt, ...player.solvedAt.slice(0, first));
            slowDown(ctx.game, player, first, from);
        }
        return result;
    }
};
