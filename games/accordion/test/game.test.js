import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, moveError, legalCommands, destinations, tapCommand, isStuck, movablePiles,
    matches, normalizeDeal, cardOf, suitOf, rankOf, CARDS, DEAL_MAX
} from '../public/js/game.js';
import { makeGame, c } from './helpers.js';

describe('配る', () => {
    it('52枚が1枚ずつの山になり、同じシードなら同じ並びになる', () => {
        const game = createGame({ seed: 7 });
        expect(game.piles).toHaveLength(CARDS);
        expect(game.piles.every(pile => pile.length === 1)).toBe(true);
        expect(new Set(game.piles.flat()).size).toBe(CARDS);
        expect(createGame({ seed: 7 })).toEqual(game);
        expect(createGame({ seed: 8 }).piles).not.toEqual(game.piles);
    });
});

describe('重ねられる組', () => {
    it('スートか数字のどちらかが同じなら重ねられる', () => {
        expect(matches(c('H3'), c('HK'))).toBe(true);
        expect(matches(c('H3'), c('S3'))).toBe(true);
        expect(matches(c('H3'), c('S4'))).toBe(false);
        expect(suitOf(c('D9'))).toBe(2);
        expect(rankOf(c('DT'))).toBe(9);
        expect(cardOf(3, 12)).toBe(c('CK'));
    });
});

describe('動かせる範囲', () => {
    it('すぐ左と3つ左だけ。2つ左・4つ左には重ねられない', () => {
        const game = makeGame('S5 S6 S7 S8 S9 ST');
        expect(destinations(game, 5)).toEqual([2, 4]); // 3つ左が先
        expect(moveError(game, { from: 5, to: 3 })).toMatch(/3つ左/);
        expect(moveError(game, { from: 5, to: 1 })).toMatch(/3つ左/);
        expect(moveError(game, { from: 5, to: 4 })).toBeNull();
        expect(moveError(game, { from: 5, to: 2 })).toBeNull();
    });

    it('先頭の山は動かせず、右へも動かせない', () => {
        const game = makeGame('S5 S6 S7 S8');
        expect(destinations(game, 0)).toEqual([]);
        expect(moveError(game, { from: 1, to: 2 })).not.toBeNull();
        expect(moveError(game, { from: 1, to: 9 })).not.toBeNull();
    });

    it('スートも数字も違えば重ねられない', () => {
        const game = makeGame('S5 H6 D7 C8');
        expect(legalCommands(game)).toEqual([]);
        expect(isStuck(game)).toBe(true);
    });
});

describe('操作', () => {
    it('山ごと動いて、列が1つ短くなり、右の山が1つずつ左へ詰まる', () => {
        const game = makeGame('S5 S9 H9 D2');
        expect(applyCommand(game, { type: 'move', from: 2, to: 1 }).ok).toBe(true);
        expect(game.piles).toEqual([[c('S5')], [c('S9'), c('H9')], [c('D2')]]);
        // 重ねた山の一番上の札（♥9）が、次の手を決める
        expect(destinations(game, 2)).toEqual([]);
        expect(game.commands).toEqual([{ type: 'move', from: 2, to: 1 }]);
    });

    it('積み重ねた山は、全部まとめて動く', () => {
        const game = makeGame('S5 S9 H9 H3');
        applyCommand(game, { type: 'move', from: 2, to: 1 });
        applyCommand(game, { type: 'move', from: 2, to: 1 }); // ♥3 を ♥9 の上へ
        expect(game.piles).toEqual([[c('S5')], [c('S9'), c('H9'), c('H3')]]);
        expect(applyCommand(game, { type: 'move', from: 1, to: 0 }).ok).toBe(false); // ♥3 と ♠5 は組にならない
    });

    it('動かせない手は、理由つきで断り、局面を変えない', () => {
        const game = makeGame('S5 H6 D7 C8');
        const before = JSON.stringify(game);
        const result = applyCommand(game, { type: 'move', from: 3, to: 2 });
        expect(result.ok).toBe(false);
        expect(result.error).toBeTruthy();
        expect(applyCommand(game, { type: 'pass' }).ok).toBe(false);
        expect(JSON.stringify(game)).toBe(before);
    });

    it('1山になれば上がり。上がったあとは動かせない', () => {
        const game = makeGame('S5 S6');
        const result = applyCommand(game, { type: 'move', from: 1, to: 0 });
        expect(result.events.map(e => e.type)).toEqual(['move', 'win']);
        expect(game.won).toBe(true);
        expect(legalCommands(game)).toEqual([]);
        expect(isStuck(game)).toBe(false);
        expect(applyCommand(game, { type: 'move', from: 1, to: 0 }).ok).toBe(false);
    });

    it('動かせる手がなくなると、stuck の知らせが出る', () => {
        const game = makeGame('S5 S9 H9 D2 C8');
        applyCommand(game, { type: 'move', from: 2, to: 1 });
        const result = applyCommand(game, { type: 'move', from: 1, to: 0 }); // ♥9 は ♠5 と組にならない
        expect(result.ok).toBe(false);
        const stuck = makeGame('S5 S6 H7 D8');
        const done = applyCommand(stuck, { type: 'move', from: 1, to: 0 });
        expect(done.events.map(e => e.type)).toEqual(['move', 'stuck']);
        expect(isStuck(stuck)).toBe(true);
    });
});

describe('押したときの動き', () => {
    it('行き先が1つなら、その手を返す。2つ以上、または0なら null', () => {
        expect(tapCommand(makeGame('S5 H6 D7 S8'), 3)).toEqual({ type: 'move', from: 3, to: 0 });
        expect(tapCommand(makeGame('S5 S6 S7 S8'), 3)).toBeNull(); // すぐ左（♠7）と3つ左（♠5）の2つ → 選んでもらう
        expect(tapCommand(makeGame('S5 H6 D7 C8'), 3)).toBeNull(); // 0
    });

    it('動かせる山の一覧', () => {
        const game = makeGame('S5 H6 D7 S8');
        expect(movablePiles(game)).toEqual([3]);
    });
});

describe('ディール番号', () => {
    it('1〜上限の整数だけを受け付ける', () => {
        expect(normalizeDeal('123456')).toBe(123456);
        expect(normalizeDeal(' 7 ')).toBe(7);
        expect(normalizeDeal(DEAL_MAX)).toBe(DEAL_MAX);
        for (const bad of ['', '0', '-1', '1.5', 'abc', String(DEAL_MAX + 1), null, undefined]) expect(normalizeDeal(bad)).toBeNull();
    });
});
