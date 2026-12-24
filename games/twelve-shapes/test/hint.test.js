import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { solveNow } from '../public/js/solver.js';

describe('ヒント', () => {
    it('1つずつ出された形を置くと、完成する', () => {
        const game = new Game({ level: 'strong', stage: 3 });
        while (!game.solved) {
            const result = solveNow(...game.searchArgs());
            expect(result.status).toBe('found');
            expect(game.applyCommand({ type: 'place', ...result.solution[0] })).toBe(true);
        }
    });

    it('解けない置き方は、none になる', () => {
        const game = new Game({ level: 'strong', stage: 3 });
        // U の口のますが、左の上の角で囲まれて埋められない置き方
        game.applyCommand({ type: 'place', piece: 'U', o: 0, x: 0, y: 0 });
        const result = solveNow(...game.searchArgs());
        expect(result.status).toBe('none');
    });
});
