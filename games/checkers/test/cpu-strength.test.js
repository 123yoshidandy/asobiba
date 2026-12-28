// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, perft, WIN } from '../public/js/engine.js';
import { legalMoves, applyMove, initialBoard, sqName, RED, WHITE } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardFrom, gameFrom } from './helpers.js';

// 手を指さずに読むだけの確認用：盤から、赤の手番のビューを作る
const viewOf = (board, current = 0) => createGameView(gameFrom(board, { current }), current);

// ルールだけで数えた、手の列の数（engine.js の速い数え方と突き合わせる）
const slowPerft = (board, color, depth) => (depth === 0 ? 1
    : legalMoves(board, color).reduce((sum, m) => sum + slowPerft(applyMove(board, m), 3 - color, depth - 1), 0));

// シード付きの乱数で、n 手打った局面
function randomPosition(seed, plies) {
    const random = createRandom(seed);
    let board = initialBoard();
    let color = RED;
    for (let i = 0; i < plies; i++) {
        const moves = legalMoves(board, color);
        if (!moves.length) break;
        board = applyMove(board, moves[Math.floor(random() * moves.length)]);
        color = 3 - color;
    }
    return { board, color };
}

describe('CPU どうしの試合', () => {
    it('ふつうはやさしいに、つよいはふつうに勝ち越す', () => {
        const a = runMatches({ games: 12, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(10);
        const b = runMatches({ games: 4, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    });
});
