import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PAIRS, deckIds, comboOf, beats, showsOf } from '../public/js/cards.js';
import { createRound, moveError, applyMove, scoresOfRound } from '../public/js/round.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

// 上が top の札
const c = (top, bottom) => {
    const id = PAIRS.findIndex(([a, b]) => a === Math.min(top, bottom) && b === Math.max(top, bottom));
    return id * 2 + (top > bottom ? 1 : 0);
};
const play = (game, until = () => game.isOver()) => {
    for (let i = 0; i < 4000 && !until(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES.normal), game.lastError).toBe(true);
};

describe('ならび固定のルール', () => {
    it.each([[3, 36], [4, 44], [5, 45]])('%i人は%i枚を同じ数ずつ配る', (count, size) => {
        expect(deckIds(count)).toHaveLength(size);
        const game = makeGame(1, count);
        expect(game.state.hands.map(h => h.length)).toEqual(Array(count).fill(size / count));
    });

    it('組の強さは、枚数、同じ数の組、数の大きさの順', () => {
        expect(comboOf([3, 5])).toBeNull();
        expect(comboOf([3, 4, 3])).toBeNull();
        expect(beats(comboOf([1, 2, 3]), comboOf([9, 9]))).toBe(true);
        expect(beats(comboOf([2, 2]), comboOf([8, 9]))).toBe(true);
        expect(beats(comboOf([9, 8]), comboOf([7, 8]))).toBe(true);
        expect(beats(comboOf([4]), comboOf([4]))).toBe(false);
    });

    it('続いて並んだ札だけを出せて、場の札は取る', () => {
        const r = createRound([[c(1, 2), c(5, 2), c(5, 3)], [c(6, 1), c(3, 9)], [c(7, 1), c(8, 1)]], 0);
        expect(moveError(r, 0, { type: 'show', start: 0, count: 2 })).toBeTruthy();
        applyMove(r, { type: 'show', start: 1, count: 2 });
        expect(showsOf(r.hands[1], r.table)).toEqual([]);
        applyMove(r, { type: 'scout', end: 'right', at: 0, flip: true, both: false });
        expect(r.hands[1]).toHaveLength(3);
        expect(r.chips[0]).toBe(1);
        applyMove(r, { type: 'scout', end: 'left', at: 2, flip: false, both: false });
        expect(r.over).toEqual({ reason: 'held', seat: 0 });
        // 場の持ち主は、残った手札を引かない
        expect(scoresOfRound(r).map(x => x.score)).toEqual([2, -3, -3]);
    });

    it('取ってすぐ出すは、1回に一度だけ', () => {
        const r = createRound([[c(4, 1), c(9, 1)], [c(4, 2), c(6, 2)], [c(7, 1), c(8, 1)]], 0);
        applyMove(r, { type: 'show', start: 0, count: 1 });
        const both = { type: 'scout', end: 'left', at: 0, flip: false, both: true };
        expect(moveError(r, 1, both)).toBeNull();
        applyMove(r, both);
        expect(r.turn).toBe(1);
        expect(moveError(r, 1, { ...both, both: false })).toBeTruthy();
        applyMove(r, { type: 'show', start: 0, count: 2 });
        expect(r.used[1]).toBe(true);
    });

    it.each([3, 4, 5])('%i人：人数と同じ回数で終わり、記録から同じ局面になる', (count) => {
        const game = makeGame(count, count);
        play(game);
        expect(game.round).toBe(count);
        expect(game.winners.length).toBeGreaterThan(0);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.logs).toEqual(game.logs);
    });

    it('ほかの人の手札・向きの選び方・取った札の向きは、ビューに入らない', () => {
        const game = makeGame(4, 3);
        game.applyCommand(0, { type: 'flip', flip: true });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.state.hands[1]);
        expect(view.players[0].hand).toBeUndefined();
        expect(view.players[0].ready).toBe(true);
        expect(JSON.stringify(view)).not.toContain('"flip":true');
        expect(createGameView(game, null).hand).toEqual([]);
        play(game, () => game.last?.type === 'scout');
        expect(game.last).not.toHaveProperty('flip');
        expect(createGameView(game, null).hand).toEqual([]);
    });
});
