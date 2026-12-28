import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { SQUARES, SIZE, groupSquares, rentOf } from '../public/js/town.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, snapshot } from './helpers.js';

const give = (game, seat, squares) => squares.forEach(i => { game.owner[i] = seat; });

describe('ルール', () => {
    it('盤は24マスで、土地は組ごとに2〜3か所', () => {
        expect(SIZE).toBe(24);
        [0, 1, 2, 3, 4].forEach(g => expect([2, 3]).toContain(groupSquares(g).length));
        SQUARES.forEach(s => expect(s.name).toHaveLength(2));
    });

    it('組がそろうと家賃が上がり、建物を建てられる', () => {
        const game = makeGame(1, 2);
        const [first] = groupSquares(0);
        give(game, 0, [first]);
        expect(game.rent(first)).toBe(rentOf(first, 0));
        expect(game.applyCommand(0, { type: 'build', square: first })).toBe(false);
        give(game, 0, groupSquares(0));
        expect(game.rent(first)).toBe(rentOf(first, 1));
        expect(game.applyCommand(0, { type: 'build', square: first })).toBe(true);
        expect(game.rent(first)).toBe(rentOf(first, 2));
    });

    it('持ちかけは1回だけ。受けると土地とお金が移る', () => {
        const game = makeGame(1, 2);
        const [first, second] = groupSquares(1);
        give(game, 1, [first]);
        give(game, 0, [second]);
        expect(game.applyCommand(0, { type: 'offer', square: first, give: null, rate: 2 })).toBe(true);
        expect(game.actors()).toEqual([1]);
        const cash = game.players[0].cash;
        expect(game.applyCommand(1, { type: 'answer', accept: true })).toBe(true);
        expect(game.owner[first]).toBe(0);
        expect(game.players[0].cash).toBe(cash - SQUARES[first].price * 2);
        expect(game.applyCommand(0, { type: 'offer', square: second, give: null, rate: 2 })).toBe(false);
    });

    it('払えないときは売ってから払い、売っても足りなければ破産で終わる', () => {
        const game = makeGame(1, 2);
        game.players[0].cash = 10;
        give(game, 0, [groupSquares(3)[0]]);
        game.charge(0, [{ to: 1, amount: 100 }]);
        expect(game.phase).toBe('pay');
        expect(game.applyCommand(0, { type: 'sell', square: groupSquares(3)[0] })).toBe(true);
        expect(game.players[0].cash).toBe(20);
        game.charge(0, [{ to: 1, amount: 5000 }]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
    });

    it('断った操作は状態を変えない。ビューにシードとくじの順は入らない', () => {
        const game = makeGame(5, 3);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'buy' })).toBe(false);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        const view = createGameView(game, 0);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(view.deck).toBeUndefined();
    });

    it('設定がなければ、12ラウンド', () => {
        expect(new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 }).options.rounds).toBe('12');
    });
});

describe('土地の番号の形', () => {
    it('番号でない土地は持ちかけられない', () => {
        const game = makeGame(1, 2);
        const square = SQUARES.findIndex(s => s.type === 'land');
        const seat = game.turn;
        game.phase = 'roll';
        game.owner[square] = 1 - seat;
        game.players[seat].cash = 9999;
        expect(game.applyCommand(seat, { type: 'offer', square: String(square), give: null, rate: 2 })).toBe(false);
        expect(game.applyCommand(seat, { type: 'offer', square, give: null, rate: 2 })).toBe(true);
    });
});
