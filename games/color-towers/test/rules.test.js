import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, pieceFor, BOARD, tintOf, pushOf, commandError } from '../public/js/rules.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
const empty = (over = {}) => ({ ...createState(), board: Array(64).fill(0), ...over });

describe('カミサドの決まり', () => {
    it('盤は各行・各列に8色が1つずつで、塔の色は立っているマスの色', () => {
        for (let k = 0; k < 8; k++) {
            expect(new Set(BOARD.slice(k * 8, k * 8 + 8)).size).toBe(8);
            expect(new Set(BOARD.filter((_, i) => i % 8 === k)).size).toBe(8);
        }
        createState().board.forEach((piece, i) => {
            if (piece) expect(tintOf(piece)).toBe(BOARD[i]);
        });
    });

    it('塔は前と斜め前だけに進み、止まったマスの色が次の塔になる', () => {
        const start = createState();
        const list = legalCommands(start);
        expect(list.every(c => c.to < 56)).toBe(true);
        const next = applyTo(start, list[0]);
        expect(next.turn).toBe(2);
        expect(next.color).toBe(BOARD[list[0].to]);
        expect(legalCommands(next).every(c => c.color === next.color)).toBe(true);
        expect(commandError(next, { type: 'move', color: (next.color + 1) % 8, to: 20 })).toBeTruthy();
    });

    it('相手の端の列に着いたら勝ち', () => {
        const state = empty({ color: 0 });
        state.board[8] = pieceFor(1, 0);
        const after = applyTo(state, { type: 'move', color: 0, to: 0 });
        expect(after.over).toBe(true);
        expect(after.winner).toBe(1);
    });

    it('両者とも動けないときは、最後に動かした側の負け', () => {
        // 白の塔（左上）も、黒の塔（32）も前がふさがる形
        const state = empty({ color: 0 });
        const tint = BOARD[32];
        state.board[40] = pieceFor(1, 0);
        state.board[0] = pieceFor(2, tint);
        state.board[8] = pieceFor(1, 1);
        state.board[9] = pieceFor(1, 2);
        state.board[24] = pieceFor(2, (tint + 1) % 8);
        state.board[25] = pieceFor(2, (tint + 2) % 8);
        const after = applyTo(state, { type: 'move', color: 0, to: 32 });
        expect(after.reason).toBe('deadlock');
        expect(after.winner).toBe(2);
    });

    it('3点先取：ゴールした塔は押せる塔になり、次の対局は負けた側から', () => {
        const state = empty({ color: 0, match: 3 });
        state.board[8] = pieceFor(1, 0);
        const won = applyTo(state, { type: 'move', color: 0, to: 0 });
        expect(won.over).toBe(false);
        expect(won.score).toEqual([1, 0]);
        expect(legalCommands(won)).toEqual([{ type: 'next' }]);
        const next = applyTo(won, { type: 'next' });
        expect(next.turn).toBe(2);
        expect(next.sumo[pieceFor(1, 0)]).toBe(true);
    });

    it('押せる塔は、真ん前の相手の塔を1マス押し、続けて指す', () => {
        const state = empty({ color: 0, match: 3 });
        state.sumo[pieceFor(1, 0)] = true;
        state.board[40] = pieceFor(1, 0);
        state.board[32] = pieceFor(2, 1);
        state.board[58] = pieceFor(1, BOARD[24]);
        expect(pushOf(state, 0)).toEqual({ from: 40, at: 32, to: 24 });
        const after = applyTo(state, { type: 'push', color: 0 });
        expect(after.board[32]).toBe(pieceFor(1, 0));
        expect(after.board[24]).toBe(pieceFor(2, 1));
    });
});

describe('記録からの再現', () => {
    it('自動対局の記録から、同じ局面になる（3点先取）', () => {
        const game = new Game(players, { match: 3 });
        for (let i = 0; i < 300 && !game.isOver(); i++) {
            const list = game.legal();
            game.applyCommand(game.current, list[(i * 7) % list.length]);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
    });
});
