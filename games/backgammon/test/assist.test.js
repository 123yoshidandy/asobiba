import { describe, it, expect } from 'vitest';
import { destinations, stuckReason, foldRivalTurn, describeTurn, originsOf } from '../public/js/assist.js';
import { legalPlays, createBoard } from '../public/js/rules.js';
import { board } from './helpers.js';

const args = (b, dice, steps, from) => [b, 0, dice, steps, from, legalPlays(b, 0, dice)];

describe('行き先（destinations）', () => {
    it('途中で打つ順と打たない順があれば、打たない順を選ぶ', () => {
        // 自分の 10 にいる駒を 3 と 5 で 2 まで。7（相手から見て 18）に相手の1枚がある
        for (const dice of [[3, 5], [5, 3]]) {
            const b = board({ 10: 1, 6: 14 }, { 18: 1, 6: 14 });
            expect(destinations(...args(b, dice, [], 10)).get(2)).toEqual([[10, 5], [5, 3]]);
        }
    });
});

describe('動かせない理由（stuckReason）', () => {
    it('バー・ふさがれた駒・駒のない点', () => {
        expect(stuckReason(...args(board({ 25: 1, 13: 14 }, { 6: 15 }), [3, 5], [], 13))).toBe('バーの駒を先に入れます');
        // 6 の駒の行き先（3 と 1）が両方ふさがれている（相手から見て 22 と 24）
        expect(stuckReason(...args(board({ 6: 1, 13: 14 }, { 22: 2, 24: 2, 6: 11 }), [3, 5], [], 6))).toBe('この駒は動かせません');
        expect(stuckReason(...args(createBoard(), [3, 1], [], 12))).toBe(null);
        expect(stuckReason(...args(createBoard(), [3, 1], [], 8))).toBe(null);   // 動かせる駒
    });
    it('片方の目しか使えないときは、大きい目を使う', () => {
        // 13 の駒は 6 でも 5 でも動けるが、続けては動けない（相手から見て 23 がふさがれている）
        const b = board({ 13: 1, 0: 14 }, { 23: 2, 6: 13 });
        expect(stuckReason(...args(b, [6, 5], [], 13))).toBe('大きい目を使います');
    });
    it('両方の目を使う手が残るように、動かせない駒がある', () => {
        const b = board({ 3: 1, 13: 1, 0: 13 }, { 8: 2, 13: 2, 23: 2, 0: 9 });
        expect(stuckReason(...args(b, [2, 1], [], 3))).toBe('両方の目を使う必要があります');
    });
});

describe('相手の直前の手', () => {
    const play = { type: 'play', seat: 1, dice: [3, 5], moves: [{ from: 13, to: 8, die: 5 }, { from: 8, to: 5, die: 3 }] };
    it('相手の手を残し、新しいゲームで消す', () => {
        const turn = foldRivalTurn(null, play, 0);
        expect(describeTurn(turn)).toBe('3・5：13→8、8→5');
        expect(originsOf(turn)).toEqual([13]);
        const mine = foldRivalTurn(turn, { type: 'play', seat: 0, dice: [1, 2], moves: [] }, 0);
        expect(mine.fresh).toBe(false);
        expect(originsOf(mine)).toEqual([]);
        expect(foldRivalTurn(mine, { type: 'newGame' }, 0)).toBe(null);
    });
    it('動けなかった番と、同じ動きのまとめ', () => {
        expect(describeTurn(foldRivalTurn(null, { type: 'noMove', seat: 1, dice: [6, 6] }, 0))).toBe('6・6：動けない');
        const move = { from: 24, to: 18, die: 6 };
        expect(describeTurn({ dice: [6, 6], moves: [move, move] })).toBe('6・6：24→18×2');
    });
});
