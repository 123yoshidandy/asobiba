import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { newGame, gameWith, boardOf, sq, move, snapshot, players } from './helpers.js';

describe('始まり', () => {
    it('きつねが先手。席は firstSeat で決まる', () => {
        const g = newGame([false, false]);
        expect([g.foxSeat, g.current, g.seatSide(0), g.seatSide(1)]).toEqual([0, 0, 1, 2]);
        const h = new Game(players([false, false]), { firstSeat: 1 });
        expect([h.foxSeat, h.current]).toEqual([1, 1]);
        expect(() => new Game([{ name: 'a' }])).toThrow();
    });

    it('がちょうの数と盤の形は options で決まり、知らない値は既定', () => {
        expect(new Game(players([false, false]), { geese: 17, variant: 'diag' }).geeseLeft()).toBe(17);
        const d = new Game(players([false, false]), { geese: 99, variant: 'x' });
        expect([d.geeseLeft(), d.variant]).toEqual([15, 'ortho']);
    });
});

describe('操作', () => {
    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [null, 'x', { type: 'pass' }, { type: 'move' }, { type: 'move', path: [1] }, { type: 'move', path: ['a', 'b'] },
            { type: 'move', path: [sq([3, 3]), 999] }, { type: 'move', path: [sq([4, 3]), sq([3, 3])] }, { type: 'move', path: [sq([3, 3]), sq([3, 5])] }];
        bad.forEach(c => expect(game.applyCommand(0, c), JSON.stringify(c)).toBe(false));
        // 相手の番
        expect(game.applyCommand(1, { type: 'move', path: [sq([4, 3]), sq([3, 3])] })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('きつねが動くと、がちょうの番。がちょうは後ろへ動かせない', () => {
        const game = newGame([false, false]);
        move(game, [3, 3], [2, 3]);
        expect(game.current).toBe(1);
        expect(game.applyCommand(1, { type: 'move', path: [sq([4, 3]), sq([5, 3])] })).toBe(false);
        move(game, [4, 3], [3, 3]);
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
    });
});

describe('取り', () => {
    it('飛び越えて取る。連続の途中で止まる手も打てる', () => {
        const base = boardOf([[3, 1], [3, 3], [6, 2], [6, 3], [6, 4], [5, 2]], [3, 0]);
        const a = gameWith(base);
        move(a, [3, 0], [3, 2], [3, 4]);
        expect(a.geeseLeft()).toBe(4);
        expect(a.captured).toBe(2);
        const b = gameWith(base);
        move(b, [3, 0], [3, 2]);
        expect(b.captured).toBe(1);
        expect(b.board[sq([3, 3])]).toBe(1);
    });
});

describe('勝ち負け', () => {
    it('きつねが動けなくなると、がちょうの勝ち', () => {
        const board = boardOf([[6, 2], [6, 4], [5, 2], [4, 3], [4, 0], [4, 1]], [6, 3]);
        const game = gameWith(board, { current: 1 });
        move(game, [5, 2], [5, 3]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason, game.winSq]).toEqual([1, 'trapped', sq([6, 3])]);
    });

    it('がちょうが6羽より少なくなると、きつねの勝ち', () => {
        const board = boardOf([[3, 4], [6, 2], [6, 3], [6, 4], [5, 2], [5, 4]], [3, 3]);
        const game = gameWith(board);
        move(game, [3, 3], [3, 5]);
        expect([game.winner, game.winReason]).toEqual([0, 'thin']);
    });

    it('がちょうが動かせなくなると、きつねの勝ち', () => {
        const board = boardOf([[0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4]], [3, 3]);
        const game = gameWith(board);
        move(game, [3, 3], [3, 2]);
        expect([game.winner, game.winReason]).toEqual([0, 'blocked']);
    });

    it('がちょうが前へ進まない手を10回続けると負け。前へ進むか取られると数え直す', () => {
        const game = gameWith(newGameBoard(), { current: 1, stall: 9 });
        move(game, [3, 0], [3, 1]);
        expect([game.winner, game.winReason]).toEqual([0, 'stall']);
        const ok = gameWith(newGameBoard(), { current: 1, stall: 9 });
        move(ok, [3, 0], [2, 0]);
        expect(ok.isOver()).toBe(false);
        expect(ok.stall).toBe(0);
    });

    it('終わったあとの操作は断る', () => {
        const game = gameWith(boardOf([[0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4]], [3, 3]));
        move(game, [3, 3], [3, 2]);
        expect(game.applyCommand(0, { type: 'move', path: [sq([3, 2]), sq([3, 3])] })).toBe(false);
        expect(game.lastError).toMatch(/終わって/);
    });
});

function newGameBoard() {
    return new Game(players([false, false]), { geese: 15 }).board;
}

describe('記録からの再現', () => {
    it('ランダムな試合を記録から再現すると、同じ状態になる（盤の形・がちょうの数ごと）', () => {
        for (const [variant, geese, seed] of [['ortho', 13, 1], ['diag', 15, 2], ['ortho', 17, 3], ['diag', 13, 4]]) {
            const game = new Game(players([false, false]), { variant, geese });
            const random = createRandom(seed);
            for (let i = 0; i < 400 && !game.isOver(); i++) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'move', path: moves[Math.floor(random() * moves.length)].path });
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again), `${variant} ${geese}`).toBe(snapshot(game));
        }
    });

    it('記録が合わなければ、例外', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', path: [1, 2] } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤・動かせる手・がちょうの数は公開され、書き換えても元に影響しない', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect([view.left, view.captured, view.myTurn, view.foxSeat]).toEqual([15, 0, true, 0]);
        expect(view.moves.length).toBeGreaterThan(0);
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[3] = 9;
        expect(game.board[3]).not.toBe(9);
    });
});

describe('CPU の試合', () => {
    it('どの盤の形でも、CPU どうしが最後まで進む', () => {
        for (const [variant, geese] of [['ortho', 13], ['ortho', 17], ['diag', 17]]) {
            const game = new Game(players([true, true], 'easy'), { variant, geese });
            for (let i = 0; i < 1000 && !game.isOver(); i++) if (!runCpuStep(game)) break;
            expect(game.isOver(), `${variant} ${geese}`).toBe(true);
        }
    });
});
