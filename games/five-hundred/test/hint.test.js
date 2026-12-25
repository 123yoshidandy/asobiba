import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの手）', () => {
    it('おすすめの手は、そのまま受け付けられて、局面を変えない', () => {
        const game = new Game([0, 1, 2, 3].map(i => ({ name: `P${i + 1}`, isCPU: i > 0 })), { seed: 5 });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            if (game.turn !== 0) {
                runCpuStep(game);
                continue;
            }
            const before = JSON.stringify(game.persist());
            const command = suggest(game, 0);
            expect(JSON.stringify(game.persist())).toBe(before);
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
        }
    });

    it('番でない人には出さない', () => {
        const game = new Game([0, 1, 2, 3].map(i => ({ name: `P${i + 1}` })), { seed: 5 });
        expect(suggest(game, (game.turn + 1) % 4)).toBe(null);
    });
});
