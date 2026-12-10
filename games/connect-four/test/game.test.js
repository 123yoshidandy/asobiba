import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { newGame, playCols, snapshot, players } from './helpers.js';

describe('進行', () => {
    it('赤が先手で、交互に落とす。コマは下から積まれる', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.applyCommand(0, { type: 'drop', col: 3 })).toBe(true);
        expect(game.current).toBe(1);
        expect(game.applyCommand(1, { type: 'drop', col: 3 })).toBe(true);
        expect(game.board[35 + 3]).toBe(1);
        expect(game.board[28 + 3]).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, col: 3, row: 4 });
    });

    it('firstSeat を1にすると、席1が赤で先に打つ', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
        game.applyCommand(1, { type: 'drop', col: 0 });
        expect(game.board[35]).toBe(1);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [[1, { type: 'drop', col: 0 }], [0, { type: 'drop', col: 7 }], [0, { type: 'drop', col: -1 }], [0, { type: 'drop', col: 1.5 }],
            [0, { type: 'drop', col: '2' }], [0, { type: 'move', col: 2 }], [0, null], [0, 'drop']];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('いっぱいの列には落とせない', () => {
        const game = newGame([false, false]);
        playCols(game, [0, 0, 0, 0, 0, 0]);
        expect(game.applyCommand(0, { type: 'drop', col: 0 })).toBe(false);
        expect(game.lastError).toBe('その列はいっぱいです');
        expect(game.moves()).not.toContain(0);
    });

    it('4つ並べると勝ちで、並んだマスが残り、そのあとは操作できない', () => {
        const game = newGame([false, false]);
        playCols(game, [0, 1, 0, 1, 0, 1, 0]);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winLine).toEqual([14, 21, 28, 35]);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'drop', col: 2 })).toBe(false);
    });

    it('引き分け：盤がいっぱいで、だれも4つ並べていない', () => {
        // 4つ並びのない、埋まった盤（左上の1マスだけ空けて、赤が最後に落とす）
        const game = newGame([false, false]);
        game.board = [
            0, 2, 1, 2, 1, 2, 1,
            1, 2, 1, 2, 1, 2, 1,
            2, 1, 2, 1, 2, 1, 2,
            1, 2, 1, 2, 1, 2, 1,
            1, 2, 1, 2, 1, 2, 1,
            2, 1, 2, 1, 2, 1, 2
        ];
        game.current = 0;
        expect(game.applyCommand(0, { type: 'drop', col: 0 })).toBe(true);
        expect(game.board.every(s => s !== 0)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winLine).toBeNull();
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it('ランダムな試合は必ず終わり、置いた数と盤が合う', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            let steps = 0;
            while (!game.isOver() && steps++ < 100) {
                const moves = game.moves();
                expect(game.applyCommand(game.current, { type: 'drop', col: moves[Math.floor(random() * moves.length)] })).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const { red, yellow, empty } = game.counts();
            expect(red + yellow).toBe(game.ply);
            expect(red + yellow + empty).toBe(42);
        }
    });
});

describe('記録からの再現', () => {
    it('記録を渡すと、同じ局面になる（途中でも終局でも）', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            while (!game.isOver()) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'drop', col: moves[Math.floor(random() * moves.length)] });
                const { players: p, options, commands } = JSON.parse(JSON.stringify(game.persist()));
                expect(snapshot(Game.replay(p, options, commands))).toBe(snapshot(game));
            }
        }
    });

    it('再現できない記録は投げる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 1, command: { type: 'drop', col: 0 } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤は公開。落とせる列と自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        playCols(game, [3]);
        const view = createGameView(game, 1);
        expect(view.moves).toEqual([0, 1, 2, 3, 4, 5, 6]);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 0).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.board[0] = 1;
        expect(game.board[0]).toBe(0);
    });
});
