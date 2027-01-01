import { describe, it, expect } from 'vitest';
import { startBoard, pseudoMovesFrom, captureTargets, CELLS } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

describe('CPU の読みで使う、取る手の一覧', () => {
    it('どの駒も、動き先のうち相手の駒があるものと同じ順', () => {
        const random = createRandom(7);
        const out = new Int16Array(32);
        const board = startBoard([0, 1]);
        for (let ply = 0; ply < 200; ply++) {
            const moves = [];
            for (let from = 0; from < CELLS; from++) {
                if (!board[from]) continue;
                const targets = pseudoMovesFrom(board, from, []);
                const n = captureTargets(board, from, out);
                expect(Array.from(out.subarray(0, n))).toEqual(targets.filter((to) => board[to]));
                for (const to of targets) moves.push([from, to]);
            }
            const [from, to] = moves[Math.floor(random() * moves.length)];
            board[to] = board[from];
            board[from] = 0;
        }
    });
});
