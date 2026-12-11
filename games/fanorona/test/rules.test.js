import { describe, it, expect } from 'vitest';
import { startBoard, countPieces, CELLS, WHITE, BLACK, cellOf, hasDiagonals, next, EDGES, captureSteps, openingSteps, QUIET_LIMIT, coordName } from '../public/js/rules.js';
import { boardOf, sq, gameWith, newGame, move, stop } from './helpers.js';

describe('盤と始めの並び', () => {
    it('22個ずつで、真ん中の点だけが空き。真ん中の行は交互に並ぶ', () => {
        const b = startBoard();
        expect(b).toHaveLength(CELLS);
        expect(countPieces(b)).toEqual([1, 22, 22]);
        expect(b[cellOf(2, 4)]).toBe(0);
        expect(b.slice(18, 27)).toEqual([2, 1, 2, 1, 0, 2, 1, 2, 1]);
        expect(b.slice(0, 18).every(v => v === BLACK)).toBe(true);
        expect(b.slice(27).every(v => v === WHITE)).toBe(true);
    });

    it('斜めの線は、(行+列) が偶数の点どうしだけ。奇数の点からは斜めに動けない', () => {
        expect(hasDiagonals(cellOf(2, 2))).toBe(true);
        expect(hasDiagonals(cellOf(2, 1))).toBe(false);
        expect(next(cellOf(2, 2), 4)).toBe(cellOf(1, 1));
        expect(next(cellOf(2, 1), 4)).toBe(-1);
        expect(next(cellOf(0, 0), 0)).toBe(-1);
        // 縦横の線は 8×5 + 9×4 = 76、斜めは 4×8 + ... 全体で 76 + 32
        expect(EDGES).toHaveLength(76 + 32);
    });

    it('点の呼び名は列 A〜I・行 1〜5（下が 1）', () => {
        expect([coordName(cellOf(4, 0)), coordName(cellOf(0, 8)), coordName(cellOf(2, 4))]).toEqual(['A1', 'I5', 'E3']);
    });

    it('白の最初の手は、取る動きだけ（中央の点に入って取る）', () => {
        const steps = openingSteps(startBoard(), WHITE);
        expect(steps.length).toBe(5);
        expect(steps.every(s => s.kind !== 'paika' && s.to === cellOf(2, 4))).toBe(true);
    });
});

describe('取り方', () => {
    it('接近：着いた点のすぐ先の駒と、同じ線で続く駒を、途切れるところまで取る', () => {
        const board = boardOf([[2, 2]], [[2, 4], [2, 5], [2, 7]]);
        const step = captureSteps(board, sq([2, 2]), WHITE).find(s => s.to === sq([2, 3]));
        expect(step.kind).toBe('approach');
        expect(step.caps).toEqual([sq([2, 4]), sq([2, 5])]);
    });

    it('後退：元いた点のすぐ後ろの駒と、続く駒を取る', () => {
        const board = boardOf([[2, 5]], [[2, 4], [2, 3], [2, 1]]);
        const step = captureSteps(board, sq([2, 5]), WHITE).find(s => s.to === sq([2, 6]));
        expect(step.kind).toBe('withdraw');
        expect(step.caps).toEqual([sq([2, 4]), sq([2, 3])]);
    });

    it('接近と後退が両方できる動きは、別々の動きとして出る', () => {
        const board = boardOf([[2, 3]], [[2, 2], [2, 5]]);
        const steps = captureSteps(board, sq([2, 3]), WHITE).filter(s => s.to === sq([2, 4]));
        expect(steps.map(s => s.kind).sort()).toEqual(['approach', 'withdraw']);
    });

    it('斜めの取り：斜めの線のある点からだけ', () => {
        const board = boardOf([[3, 3]], [[1, 1]]);
        expect(captureSteps(board, sq([3, 3]), WHITE).find(s => s.to === sq([2, 2]) && s.kind === 'approach').caps).toEqual([sq([1, 1])]);
        // (2,1) は奇数の点：斜めには動けないので取れない
        const odd = boardOf([[2, 1]], [[0, 3]]);
        expect(captureSteps(odd, sq([2, 1]), WHITE)).toEqual([]);
    });

    it('取れる動きがあるときは、取る動きだけ。なければ取らない動き（パイカ）', () => {
        const board = boardOf([[2, 2], [4, 6]], [[2, 4]]);
        expect(openingSteps(board, WHITE).every(s => s.kind !== 'paika')).toBe(true);
        const none = boardOf([[2, 2]], [[0, 8]]);
        const steps = openingSteps(none, WHITE);
        expect(steps.length).toBeGreaterThan(0);
        expect(steps.every(s => s.kind === 'paika' && s.caps.length === 0)).toBe(true);
    });
});

describe('番の進み方', () => {
    it('取る動きがあるのに、取らない動きは指せない', () => {
        const game = gameWith(boardOf([[2, 2], [4, 6]], [[2, 4]]));
        expect(game.applyCommand(0, { type: 'move', from: sq([4, 6]), to: sq([3, 6]) })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', from: sq([2, 2]), to: sq([2, 3]) })).toBe(true);
        expect(game.board[sq([2, 4])]).toBe(0);
    });

    it('接近と後退の両方ができるときは、kind を省くと断る。選べば取れる', () => {
        const game = gameWith(boardOf([[2, 3]], [[2, 2], [2, 5], [0, 8]]));
        expect(game.applyCommand(0, { type: 'move', from: sq([2, 3]), to: sq([2, 4]) })).toBe(false);
        expect(game.lastError).toMatch(/選んで/);
        expect(game.commands).toHaveLength(0);
        expect(game.applyCommand(0, { type: 'move', from: sq([2, 3]), to: sq([2, 4]), kind: 'withdraw' })).toBe(true);
        expect(game.board[sq([2, 2])]).toBe(0);
        expect(game.board[sq([2, 5])]).toBe(BLACK);
        expect(game.commands[0].command).toEqual({ type: 'move', from: sq([2, 3]), to: sq([2, 4]), kind: 'withdraw' });
    });

    it('取ったあと、取れる続きがなければ、番が替わる', () => {
        const game = gameWith(boardOf([[2, 2]], [[2, 4], [0, 8]]));
        move(game, [2, 2], [2, 3]);
        expect(game.current).toBe(1);
        expect(game.chain).toBe(null);
        expect(game.ply).toBe(1);
    });

    it('続けて取れるあいだは、同じ駒が続けて動く（番は替わらない）。止めることもできる', () => {
        // (4,1)→(3,1) で (2,1) を取り、(3,1)→(3,2) で (3,3) を取れる
        const board = boardOf([[4, 1]], [[2, 1], [3, 3], [0, 8]]);
        const a = gameWith(board);
        move(a, [4, 1], [3, 1]);
        expect(a.current).toBe(0);
        expect(a.chain.sq).toBe(sq([3, 1]));
        expect(a.canStop()).toBe(true);
        move(a, [3, 1], [3, 2]);
        expect(a.current).toBe(1);
        expect(a.board[sq([3, 3])]).toBe(0);
        expect(a.lastMove.captured).toEqual([sq([2, 1]), sq([3, 3])]);

        const b = gameWith(board);
        move(b, [4, 1], [3, 1]);
        stop(b);
        expect(b.current).toBe(1);
        expect(b.board[sq([3, 3])]).toBe(BLACK);
        // 止められるのは、続けられるときだけ
        expect(b.applyCommand(1, { type: 'stop' })).toBe(false);
    });

    it('連続の途中は、ほかの駒を動かせず、続ける動きは取る動きだけ', () => {
        const game = gameWith(boardOf([[4, 1], [4, 6]], [[2, 1], [3, 3], [0, 8]]));
        move(game, [4, 1], [3, 1]);
        expect(game.applyCommand(0, { type: 'move', from: sq([4, 6]), to: sq([3, 6]) })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', from: sq([3, 1]), to: sq([3, 0]) })).toBe(false);
        expect(game.moves().every(m => m.from === sq([3, 1]) && m.kind !== 'paika')).toBe(true);
    });

    it('連続では、同じ向きには続けて動けない', () => {
        // (2,3) から右へ (2,4) に動いて、後ろの (2,2) を後退で取る。続けて右へ (2,5) に動けば (2,6) を接近で取れるが、同じ向きなので不可
        const game = gameWith(boardOf([[2, 3]], [[2, 2], [2, 6], [0, 8]]));
        const steps = game.moves().filter(m => m.to === sq([2, 4]));
        expect(steps.map(s => s.kind)).toEqual(['withdraw']);
        move(game, [2, 3], [2, 4]);
        // 続けられる動きが無い（右は同じ向き）ので、番が替わる
        expect(game.current).toBe(1);
        expect(game.chain).toBe(null);
        // 向きが違えば続けられる：(2,4) から上 (1,4) へ進んで (0,4) を取る
        const other = gameWith(boardOf([[2, 3]], [[2, 2], [0, 4], [0, 8]]));
        move(other, [2, 3], [2, 4]);
        expect(other.chain?.sq).toBe(sq([2, 4]));
        expect(other.moves().map(m => m.to)).toEqual([sq([1, 4])]);
    });

    it('連続では、通った点には戻れない', () => {
        // (2,2) 偶数点。右 (2,3) へ進み (2,4) を取る。そのあと左へ戻る (2,2) は通った点なので、後退で (2,5) を取れても不可
        const game = gameWith(boardOf([[2, 2]], [[2, 4], [1, 4], [0, 8]]));
        const steps = game.moves();
        expect(steps.some(s => s.to === sq([2, 3]))).toBe(true);
        move(game, [2, 2], [2, 3]);
        expect(game.moves().every(s => s.to !== sq([2, 2]))).toBe(true);
    });

    it('相手の駒を全部取ると勝ち', () => {
        const game = gameWith(boardOf([[2, 2]], [[2, 4]]));
        move(game, [2, 2], [2, 3]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([0, 'wiped']);
    });

    it('相手の駒を取れる最後の1手でも、続けて取れれば全部取った時点で終わる', () => {
        const game = gameWith(boardOf([[4, 1]], [[2, 1], [3, 3]]));
        move(game, [4, 1], [3, 1]);
        move(game, [3, 1], [3, 2]);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
    });

    it('取る手のないまま続くと引き分け', () => {
        const game = gameWith(boardOf([[0, 0]], [[4, 8]]), { quiet: QUIET_LIMIT - 1 });
        move(game, [0, 0], [0, 1]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([null, 'quiet']);
    });

    it('相手が動かせなくなれば、動かした側の勝ち（駒はあっても）', () => {
        // 黒 (0,0) は、(0,1)(1,0)(1,1) が白で埋まり、その先も埋まっていて動けない
        const board = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [2, 2], [4, 6]], [[0, 0]]);
        const game = gameWith(board);
        move(game, [4, 6], [4, 5]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([0, 'blocked']);
    });

    it('通らない操作は、状態を変えずに断る', () => {
        const game = newGame([false, false]);
        const bad = [null, 'move', { type: 'pass' }, { type: 'move' }, { type: 'move', from: 99, to: 4 }, { type: 'move', from: '1', to: '2' }, { type: 'move', from: 31, to: 31 }, { type: 'move', from: sq([3, 4]), to: sq([2, 4]), kind: 'x' }, { type: 'stop' }, { type: 'move', from: sq([4, 4]), to: sq([3, 4]) }];
        bad.forEach(command => {
            expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false);
        });
        expect(game.commands).toHaveLength(0);
        // 相手の番
        expect(game.applyCommand(1, { type: 'move', from: sq([1, 4]), to: sq([2, 4]) })).toBe(false);
    });
});
