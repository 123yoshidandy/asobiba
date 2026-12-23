import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, LEVELS } from '../public/js/cpu-player.js';
import { legalMoves } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

// シード付きの乱数で、数手進めた局面
function position(seed) {
    const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { size: 8 });
    const random = createRandom(seed);
    for (let i = 0; i < 4 + (seed % 4) && !game.isOver(); i++) {
        const list = legalMoves(game.board, game.size, game.seatColor(game.current));
        const m = list[Math.floor(random() * list.length)];
        game.applyCommand(game.current, { type: 'move', ...m });
    }
    return createGameView(game, game.current);
}

describe('ふつうの見落とし', () => {
    it('ときどき読みと違う手を指し、ほかは読みどおりに指す', () => {
        const views = Array.from({ length: 20 }, (_, i) => position(i + 1)).filter(v => !v.over);
        const slipped = views.map(v => JSON.stringify(chooseMove(v, 'normal')));
        const rate = LEVELS.normal.slip;
        let careful;
        try {
            LEVELS.normal.slip = Number.MIN_VALUE; // 乱数の使い方は同じで、見落としだけしない
            careful = views.map(v => JSON.stringify(chooseMove(v, 'normal')));
        } finally {
            LEVELS.normal.slip = rate;
        }
        const differ = slipped.filter((m, i) => m !== careful[i]).length;
        expect(differ).toBeGreaterThan(0);
        expect(differ).toBeLessThan(views.length);
    });
});
