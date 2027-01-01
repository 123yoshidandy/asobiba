import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';
import { startBoard, legalMoves, boardAfter } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

const keys = (moves) => moves.map((m) => `${m.from}-${m.to}`).sort();

describe('CPU の読みで使う手の一覧', () => {
    it('取る手も、動かす手も、決まりと同じ', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const random = createRandom(seed);
            let board = startBoard();
            for (let ply = 0; ply < 60; ply++) {
                const side = 1 + (ply % 2);
                const moves = legalMoves(board, side);
                if (!moves.length) break;
                expect(keys(analyze(board, side, { depth: 0 }).scored)).toEqual(keys(moves));
                const captures = moves.filter((m) => m.capture);
                const list = captures.length && random() < 0.7 ? captures : moves;
                const move = list[Math.floor(random() * list.length)];
                board = boardAfter(board, move.from, move.to).board;
            }
        }
    });
});
