import { describe, it, expect, vi, afterEach } from 'vitest';
import { suggest, evaluate } from '../public/js/hint.js';
import { createGame, applyCommand, legalDirs, slide, LEVEL_IDS } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

afterEach(() => vi.restoreAllMocks());

const withBoard = (board, level = 'normal') => {
    const game = createGame({ seed: 1, level });
    game.board = board.slice();
    return game;
};

// ヒントの手だけで、動かせなくなるか手数の上限まで遊ぶ
function playWithHints(seed, level, maxMoves, depth = 1) {
    const game = createGame({ seed, level });
    while (!game.over && game.moves < maxMoves) {
        const { dir } = suggest(game, { depth });
        if (!applyCommand(game, { type: 'move', dir }).ok) break;
    }
    return game;
}

describe('ヒント', () => {
    it.each(LEVEL_IDS)('動かせる向きをすすめる（%s）', (level) => {
        const game = createGame({ seed: 4, level });
        for (let k = 0; k < 40 && !game.over; k++) {
            const { dir, scores } = suggest(game);
            expect(legalDirs(game.board, game.size)).toContain(dir);
            for (const d of ['up', 'right', 'down', 'left']) expect(scores[d] === null).toBe(!slide(game.board, game.size, d).moved);
            applyCommand(game, { type: 'move', dir });
        }
    });

    it('動かせる向きがなければ dir は null', () => {
        const game = withBoard([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]);
        expect(suggest(game).dir).toBeNull();
    });

    it('乱数を使わず、同じ盤なら同じヒント。ゲームの状態は書き換えない', () => {
        const spy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random は使わない'); });
        const game = createGame({ seed: 8, level: 'easy' });
        const snapshot = JSON.stringify(game);
        expect(suggest(game)).toEqual(suggest(game));
        expect(JSON.stringify(game)).toBe(snapshot);
        expect(spy).not.toHaveBeenCalled();
    });

    it('大きい数を隅から動かさない（隅の 64 を残して、左か上に寄せる）', () => {
        const game = withBoard([64, 0, 0, 0, 0, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
        expect(['up', 'left']).toContain(suggest(game).dir);
    });

    it('合体できる手があって、ほかに差がなければ、合体する', () => {
        const game = withBoard([2, 2, 4, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect(suggest(game).dir).toBe('left');
    });

    it('評価は、空きマスが多いほど高い', () => {
        const a = [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        const b = [2, 4, 8, 16, 4, 2, 4, 2, 2, 4, 2, 4, 0, 0, 0, 0];
        expect(evaluate(a, 4)).toBeGreaterThan(evaluate(b, 4));
    });

    it('ヒントの手で遊ぶと、でたらめより大きなタイルを作れる（ふつう）', () => {
        let hinted = 0;
        let random = 0;
        for (let seed = 1; seed <= 3; seed++) {
            hinted += Math.max(...playWithHints(seed, 'normal', 400).board);
            const game = createGame({ seed, level: 'normal' });
            const rand = createRandom(seed + 99);
            while (!game.over && game.moves < 400) {
                const dirs = legalDirs(game.board, 4);
                applyCommand(game, { type: 'move', dir: dirs[Math.floor(rand() * dirs.length)] });
            }
            random += Math.max(...game.board);
        }
        expect(hinted / 3).toBeGreaterThanOrEqual(128);
        expect(hinted).toBeGreaterThan(random);
    });

    it('広い盤（5×5）でも、1回のヒントは1秒以内', () => {
        const game = createGame({ seed: 6, level: 'easy' });
        for (let k = 0; k < 60; k++) applyCommand(game, { type: 'move', dir: suggest(game, { depth: 1 }).dir });
        const started = Date.now();
        suggest(game);
        expect(Date.now() - started).toBeLessThan(1000);
    });
});
