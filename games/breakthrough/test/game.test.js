import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ORANGE, VIOLET, SIZES, countPieces } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('橙が先手で、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatColor(0)).toBe(ORANGE);
        move(game, sq([6, 3]), sq([5, 3]));
        expect(game.current).toBe(1);
        expect(game.board[sq([6, 3])]).toBe(0);
        expect(game.board[sq([5, 3])]).toBe(ORANGE);
        move(game, sq([1, 3]), sq([2, 3]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([1, 3]), to: sq([2, 3]), capture: false });
    });

    it('firstSeat を1にすると、席1が橙で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.orangeSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(ORANGE);
        expect(game.applyCommand(0, { type: 'move', from: sq([1, 3]), to: sq([2, 3]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([6, 3]), to: sq([5, 3]) })).toBe(true);
    });

    it('盤の大きさは options.size（6 か 8）。知らない値は 8', () => {
        expect(newGame([false, false], { size: 6 }).board).toHaveLength(36);
        expect(newGame([false, false], { size: 8 }).board).toHaveLength(64);
        expect(newGame([false, false], { size: 5 }).size).toBe(8);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            [0, null], [0, 'move'], [0, { type: 'pass' }], [0, { type: 'move' }],
            [0, { type: 'move', from: 99, to: 50 }], [0, { type: 'move', from: '48', to: 40 }],
            [0, { type: 'move', from: sq([1, 3]), to: sq([2, 3]) }],        // 相手の駒
            [0, { type: 'move', from: sq([3, 3]), to: sq([4, 3]) }],        // 空きマス
            [0, { type: 'move', from: sq([7, 3]), to: sq([6, 3]) }],        // 前に味方がいて動けない
            [0, { type: 'move', from: sq([6, 3]), to: sq([4, 3]) }],        // 2マス
            [0, { type: 'move', from: sq([6, 3]), to: sq([6, 4]) }],        // 横
            [1, { type: 'move', from: sq([1, 3]), to: sq([2, 3]) }]         // 相手の番
        ];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('斜め前の相手の駒を取ると、その駒は消えて取った駒が入る。真正面は取れない', () => {
        const game = gameWith(boardOf(8, [[4, 3]], [[3, 3], [3, 4], [0, 0]]));
        expect(game.applyCommand(0, { type: 'move', from: sq([4, 3]), to: sq([3, 3]) })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', from: sq([4, 3]), to: sq([3, 4]) })).toBe(true);
        expect(game.board[sq([3, 4])]).toBe(ORANGE);
        expect(countPieces(game.board)).toEqual({ orange: 1, violet: 2 });
        expect(game.lastMove.capture).toBe(true);
        expect(game.events.at(-1)).toMatchObject({ type: 'move', capture: true });
    });

    it('相手の最奥の列に届くと勝ち。届いた駒のマスが残り、そのあとは操作できない', () => {
        const game = gameWith(boardOf(8, [[1, 2]], [[5, 5]]));
        move(game, sq([1, 2]), sq([0, 2]));
        expect(game.isOver()).toBe(true);
        expect(game).toMatchObject({ winner: 0, winReason: 'goal', winSq: sq([0, 2]), phase: 'end' });
        expect(game.actors()).toEqual([]);
        expect(game.moves()).toEqual([]);
        expect(game.applyCommand(1, { type: 'move', from: sq([5, 5]), to: sq([6, 5]) })).toBe(false);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('紫は下の端（6×6 なら r=5）に届くと勝ち', () => {
        const game = gameWith(boardOf(6, [[1, 1]], [[4, 3]]), { size: 6, current: 1 });
        move(game, sq([4, 3], 6), sq([5, 3], 6));
        expect(game).toMatchObject({ winner: 1, winReason: 'goal' });
    });

    it('相手の駒を全部取ると勝ち', () => {
        const game = gameWith(boardOf(8, [[4, 3]], [[3, 4]]));
        move(game, sq([4, 3]), sq([3, 4]));
        expect(game).toMatchObject({ winner: 0, winReason: 'wiped', winSq: null });
    });

    it('ランダムな試合は必ずどちらかの勝ちで終わり、駒の数が合う（引き分けはない）', () => {
        for (const size of SIZES) {
            for (let seed = 1; seed <= 6; seed++) {
                const random = createRandom(seed);
                const game = newGame([false, false], { size });
                let steps = 0;
                while (!game.isOver() && steps++ < 600) {
                    const moves = game.moves();
                    expect(moves.length).toBeGreaterThan(0);
                    const m = moves[Math.floor(random() * moves.length)];
                    expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to })).toBe(true);
                    const { orange, violet } = countPieces(game.board);
                    expect(orange).toBeLessThanOrEqual(2 * size);
                    expect(violet).toBeLessThanOrEqual(2 * size);
                }
                expect(game.isOver(), `${size} ${seed}`).toBe(true);
                expect([0, 1]).toContain(game.winner);
            }
        }
    });
});

describe('記録からの再現', () => {
    it('記録を渡すと、同じ局面になる（途中でも終局でも。6×6・8×8、先手の席が入れ替わっても）', () => {
        for (const [size, firstSeat] of [[8, 0], [6, 1], [8, 1]]) {
            const random = createRandom(size + firstSeat);
            const game = newGame([false, false], { size, firstSeat });
            let steps = 0;
            while (!game.isOver() && steps++ < 600) {
                const moves = game.moves();
                const m = moves[Math.floor(random() * moves.length)];
                game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
                if (steps === 10) {
                    const mid = JSON.parse(JSON.stringify(game.persist()));
                    expect(snapshot(Game.replay(mid.players, mid.options, mid.commands))).toBe(snapshot(game));
                }
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.winner).toBe(game.winner);
        }
    });

    it('再現できない記録は投げる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow('再現できませんでした');
    });
});

describe('ビュー', () => {
    it('盤は公開。動かせる手・駒の数・自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.size).toBe(8);
        expect(view.counts).toEqual({ orange: 16, violet: 16 });
        expect(view.moves.length).toBe(3 * 6 + 4);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[0] = 0;
        expect(game.board[0]).toBe(VIOLET);
    });
});
