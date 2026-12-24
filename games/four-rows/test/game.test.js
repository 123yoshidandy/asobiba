import { describe, it, expect } from 'vitest';
import Game, { canMark, rowScore, posOf, numberAt, LAST } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('四色の数けしのルール', () => {
    it('左から右へだけ付けられる。右端は×が5つ以上のときだけ', () => {
        expect(canMark([3], 2)).toBe(false);
        expect(canMark([3], 4)).toBe(true);
        expect(canMark([0, 1, 2, 3], LAST)).toBe(false);
        expect(canMark([0, 1, 2, 3, 4], LAST)).toBe(true);
        expect(numberAt(2, 0)).toBe(12);
        expect(posOf(3, 2)).toBe(LAST);
    });

    it('点は×の数の三角数。右端の分は1つ多い', () => {
        expect(rowScore([0, 1, 2])).toBe(6);
        expect(rowScore([0, 1, 2, 3, 4, LAST])).toBe(28);
    });

    it('白の選択は、そろうまで用紙にもビューにも出ない', () => {
        const game = makeGame(2, 3);
        game.applyCommand(game.turn, { type: 'roll' });
        const seat = game.actors()[0];
        const move = game.moves(seat)[0];
        game.applyCommand(seat, { type: 'mark', ...move });
        const other = createGameView(game, (seat + 1) % 3);
        expect(other.players[seat].rows.flat()).toEqual([]);
        expect(other.mine).toBe(null);
        expect(createGameView(game, null).mine).toBe(null);
        expect(createGameView(game, seat).mine).toEqual(move);
    });

    it('番の人がどちらも付けないと失敗。4回で終わる', () => {
        const game = makeGame(3, 2);
        while (!game.isOver()) {
            const seat = game.actors()[0];
            game.applyCommand(seat, { type: game.phase === 'roll' ? 'roll' : 'pass' });
        }
        expect(Math.max(...game.players.map(p => p.penalty))).toBe(4);
    });

    it('記録から同じ局面を再現できる', () => {
        const game = makeGame(4, 3);
        while (!game.isOver()) runCpuStep(game, game.actors()[0], PROFILES.strong);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.logs).toEqual(game.logs);
    });
});
