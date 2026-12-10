import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    slide, canMove, spawnAt, createGame, applyCommand, legalDirs, maxTile, normalizeLevel, logText,
    LEVELS, LEVEL_IDS, DEFAULT_LEVEL, DIRS
} from '../public/js/game.js';

afterEach(() => vi.restoreAllMocks());

// 4×4 の盤を、行ごとに書いて1次元にする
const board4 = (...rows) => rows.flat();
const row = (cells, dir = 'left') => {
    const n = cells.length;
    const board = [...cells, ...new Array(n * (n - 1)).fill(0)];
    return slide(board, n, dir).board.slice(0, n);
};

describe('滑る・合体する', () => {
    it('全部のタイルが、向きの先頭へ寄る', () => {
        expect(row([0, 2, 0, 4])).toEqual([2, 4, 0, 0]);
        expect(row([0, 2, 0, 4], 'right')).toEqual([0, 0, 2, 4]);
    });

    it('同じ数字がぶつかると合体して2倍になる', () => {
        expect(row([2, 2, 0, 0])).toEqual([4, 0, 0, 0]);
        expect(row([0, 2, 0, 2])).toEqual([4, 0, 0, 0]);
        expect(row([4, 4, 8, 0])).toEqual([8, 8, 0, 0]);
    });

    it('1回の操作で、1つのタイルが合体するのは1回だけ（できたタイルは、その手ではもう合体しない）', () => {
        expect(row([2, 2, 2, 2])).toEqual([4, 4, 0, 0]);
        expect(row([4, 2, 2, 0])).toEqual([4, 4, 0, 0]);
        expect(row([2, 2, 4, 0])).toEqual([4, 4, 0, 0]);
        expect(row([2, 2, 2, 0])).toEqual([4, 2, 0, 0]);
        expect(row([2, 2, 2, 0], 'right')).toEqual([0, 0, 2, 4]);
    });

    it('4つの向きとも、同じ規則で滑る（上下も左右も）', () => {
        const board = board4([2, 0, 0, 2], [0, 4, 0, 0], [0, 0, 0, 0], [2, 0, 4, 0]);
        expect(slide(board, 4, 'left').board).toEqual(board4([4, 0, 0, 0], [4, 0, 0, 0], [0, 0, 0, 0], [2, 4, 0, 0]));
        expect(slide(board, 4, 'right').board).toEqual(board4([0, 0, 0, 4], [0, 0, 0, 4], [0, 0, 0, 0], [0, 0, 2, 4]));
        expect(slide(board, 4, 'up').board).toEqual(board4([4, 4, 4, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]));
        expect(slide(board, 4, 'down').board).toEqual(board4([0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [4, 4, 4, 2]));
    });

    it('合体で増えた数が得点になる。動かなければ moved は false', () => {
        const result = slide(board4([2, 2, 4, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]), 4, 'left');
        expect(result.gained).toBe(4 + 8);
        expect(result.moved).toBe(true);
        const still = slide(board4([2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]), 4, 'left');
        expect(still.moved).toBe(false);
        expect(still.gained).toBe(0);
    });

    it('元の盤は書き換えない。moves は、どのタイルがどこへ動いたかを返す', () => {
        const board = board4([0, 2, 2, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
        const copy = board.slice();
        const { moves } = slide(board, 4, 'left');
        expect(board).toEqual(copy);
        expect(moves).toEqual([
            { from: 1, to: 0, value: 2, merged: false },
            { from: 2, to: 0, value: 2, merged: true },
            { from: 3, to: 1, value: 4, merged: false }
        ]);
    });

    it('3×3・5×5 の盤でも滑る', () => {
        expect(slide([2, 0, 2, 0, 0, 0, 4, 4, 0], 3, 'left').board).toEqual([4, 0, 0, 0, 0, 0, 8, 0, 0]);
        expect(slide(new Array(25).fill(0).map((_, i) => (i === 24 ? 2 : 0)), 5, 'up').board[4]).toBe(2);
    });
});

describe('動かせるか', () => {
    it('空きがあれば動かせる。埋まっていて、隣に同じ数字がなければ動かせない', () => {
        expect(canMove(board4([2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 0]), 4)).toBe(true);
        expect(canMove(board4([2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]), 4)).toBe(false);
        expect(canMove(board4([2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 2, 8]), 4)).toBe(true);
        expect(canMove(board4([2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]), 4)).toBe(false);
    });

    it('legalDirs は、盤が変わる向きだけ返す', () => {
        const board = board4([2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
        expect(legalDirs(board, 4).sort()).toEqual(['down']);
    });
});

describe('出現', () => {
    it('同じシードと番号からは、同じ場所・同じ数字（Math.random は使わない）', () => {
        const spy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random は使わない'); });
        const board = new Array(16).fill(0);
        expect(spawnAt(42, 0, board)).toEqual(spawnAt(42, 0, board));
        expect(spawnAt(42, 5, board)).toEqual(spawnAt(42, 5, board));
        expect(spy).not.toHaveBeenCalled();
    });

    it('空きマスにだけ、2 か 4 が出る。空きがなければ null', () => {
        const board = new Array(16).fill(2);
        board[7] = 0;
        for (let n = 0; n < 30; n++) expect(spawnAt(9, n, board)).toMatchObject({ i: 7 });
        expect([2, 4]).toContain(spawnAt(9, 0, board).value);
        expect(spawnAt(9, 0, new Array(16).fill(2))).toBeNull();
    });

    it('4 の割合は 1 割ほど', () => {
        const board = new Array(16).fill(0);
        let fours = 0;
        for (let n = 0; n < 2000; n++) if (spawnAt(5, n, board).value === 4) fours++;
        expect(fours).toBeGreaterThan(130);
        expect(fours).toBeLessThan(280);
    });
});

describe('ゲーム', () => {
    it('難しさは3つ（盤の大きさと目標）。知らない値はふつうに直す', () => {
        expect(LEVEL_IDS).toEqual(['easy', 'normal', 'hard']);
        expect(LEVELS.easy).toMatchObject({ size: 5, target: 2048 });
        expect(LEVELS.normal).toMatchObject({ size: 4, target: 2048 });
        expect(LEVELS.hard).toMatchObject({ size: 3, target: 256 });
        expect(normalizeLevel('hard')).toBe('hard');
        expect(normalizeLevel('expert')).toBe(DEFAULT_LEVEL);
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it.each(LEVEL_IDS)('始めると、盤にタイルが2つある（%s）', (level) => {
        const game = createGame({ seed: 3, level });
        expect(game.board).toHaveLength(LEVELS[level].size ** 2);
        expect(game.board.filter(Boolean)).toHaveLength(2);
        expect(game.board.every(v => v === 0 || v === 2 || v === 4)).toBe(true);
        expect(game.score).toBe(0);
        expect(game.moves).toBe(0);
    });

    it('動かすと、新しいタイルが1つ現れ、手数が増える。動かない向きは何も起きない', () => {
        const game = createGame({ seed: 11, level: 'normal' });
        const dir = legalDirs(game.board, 4)[0];
        const before = game.board.filter(Boolean).length;
        const result = applyCommand(game, { type: 'move', dir });
        expect(result.ok).toBe(true);
        expect(result.spawn).toBeTruthy();
        expect(game.moves).toBe(1);
        expect(game.board.filter(Boolean).length).toBe(before + 1 - result.merges);
        const still = DIRS.find(d => !slide(game.board, 4, d).moved);
        if (still) {
            const snapshot = JSON.stringify(game);
            expect(applyCommand(game, { type: 'move', dir: still })).toMatchObject({ ok: false, reason: 'no-move' });
            expect(JSON.stringify(game)).toBe(snapshot);
        }
    });

    it('目標のタイルを作るとクリア（newlyWon は1回だけ。そのあとも続けられる）', () => {
        const game = createGame({ seed: 1, level: 'hard' });
        game.board = [128, 128, 0, 0, 0, 0, 0, 0, 0];
        const result = applyCommand(game, { type: 'move', dir: 'left' });
        expect(result.newlyWon).toBe(true);
        expect(game.won).toBe(true);
        expect(game.over).toBe(false);
        const next = applyCommand(game, { type: 'move', dir: 'down' });
        expect(next.ok).toBe(true);
        expect(next.newlyWon).toBe(false);
    });

    it('動かせなくなるとゲームオーバー。そのあとの操作は受けない', () => {
        const game = createGame({ seed: 1, level: 'normal' });
        // 右に動かすと左下が空き、そこに 2 か 4 が入っても、合体できる組が残らない盤
        game.board = board4([2, 4, 2, 4], [4, 2, 4, 2], [8, 4, 2, 4], [16, 0, 8, 2]);
        const result = applyCommand(game, { type: 'move', dir: 'right' });
        expect(result.ok).toBe(true);
        expect(result.over).toBe(true);
        expect(game.over).toBe(true);
        expect(canMove(game.board, 4)).toBe(false);
        expect(applyCommand(game, { type: 'move', dir: 'left' })).toMatchObject({ ok: false, reason: 'over' });
    });

    it('得点は合体の合計。最大のタイルを数えられる', () => {
        const game = createGame({ seed: 1, level: 'normal' });
        game.board = board4([8, 8, 4, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
        applyCommand(game, { type: 'move', dir: 'left' });
        expect(game.score).toBe(16 + 8);
        expect(maxTile(game.board)).toBe(16);
    });

    it('知らない操作は受けない', () => {
        const game = createGame({ seed: 1 });
        expect(applyCommand(game, { type: 'fly' }).ok).toBe(false);
        expect(applyCommand(game, { type: 'move', dir: 'north' }).ok).toBe(false);
    });
});

describe('1手戻す', () => {
    it('直前の1手だけ戻せる（連続では戻せない）。同じ手を打てば、同じタイルが現れる', () => {
        const game = createGame({ seed: 21, level: 'normal' });
        const first = createGame({ seed: 21, level: 'normal' }).board.slice();
        const dir = legalDirs(game.board, 4)[0];
        applyCommand(game, { type: 'move', dir });
        const afterFirst = game.board.slice();
        expect(game.prev).toBeTruthy();
        expect(applyCommand(game, { type: 'undo' }).ok).toBe(true);
        expect(game.board).toEqual(first);
        expect(game.moves).toBe(0);
        expect(game.score).toBe(0);
        expect(game.undos).toBe(1);
        expect(applyCommand(game, { type: 'undo' })).toMatchObject({ ok: false, reason: 'no-undo' });
        applyCommand(game, { type: 'move', dir });
        expect(game.board).toEqual(afterFirst);
    });

    it('目標を作った手を戻すと、クリアの印も戻る', () => {
        const game = createGame({ seed: 1, level: 'hard' });
        game.board = [128, 128, 0, 0, 0, 0, 0, 0, 0];
        applyCommand(game, { type: 'move', dir: 'left' });
        expect(game.won).toBe(true);
        applyCommand(game, { type: 'undo' });
        expect(game.won).toBe(false);
        expect(game.board.slice(0, 2)).toEqual([128, 128]);
    });
});

describe('履歴', () => {
    it('動かした順に、向きと合体を残す', () => {
        const game = createGame({ seed: 1, level: 'normal' });
        game.board = board4([2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
        applyCommand(game, { type: 'move', dir: 'left' });
        expect(game.log).toHaveLength(1);
        expect(game.log[0]).toMatchObject({ n: 1, dir: 'left', gained: 4, merges: 1 });
        expect(logText(game.log[0])).toContain('1手目');
        expect(logText(game.log[0])).toContain('+4');
    });
});
