import { describe, it, expect } from 'vitest';
import { blockedReason, hintReason } from '../public/js/reasons.js';
import { emptyScores } from '../public/js/game.js';

const view = (patch = {}, scores = {}) => ({
    phase: 'play', turn: 0, you: 0, rolled: true, joker: false, dice: [1, 2, 3, 4, 6], options: {},
    players: [{ scores: { ...emptyScores(), ...scores } }], ...patch
});

describe('書けない理由（blockedReason）', () => {
    it('振る前・記入済み・ジョーカーで理由を分ける', () => {
        expect(blockedReason(view({ rolled: false }), 'ones')).toBe('先に「振る」を押してください');
        expect(blockedReason(view({}, { ones: 3 }), 'ones')).toBe('その欄は記入済みです');
        const joker = { joker: true, dice: [2, 2, 2, 2, 2] };
        expect(blockedReason(view({ ...joker, options: { twos: { points: 10, bonus: 0 } } }), 'chance')).toBe('ジョーカー：上段の「2の目」に書きます');
        expect(blockedReason(view({ ...joker, options: { chance: { points: 10, bonus: 0 } } }), 'ones')).toBe('ジョーカー：下段の空いている欄に書きます');
    });

    it('書ける欄と、自分の番でないときは null', () => {
        expect(blockedReason(view({ options: { ones: { points: 1, bonus: 0 } } }), 'ones')).toBe(null);
        expect(blockedReason(view({ turn: 1 }), 'ones')).toBe(null);
        expect(blockedReason(view({ phase: 'end' }), 'ones')).toBe(null);
    });
});

describe('ヒントの理由（hintReason）', () => {
    const scores = emptyScores();
    it('書く手', () => {
        expect(hintReason(scores, [5, 5, 5, 1, 2], { type: 'score', category: 'fives' })).toBe('上段ボーナスに近づく');
        expect(hintReason(scores, [1, 2, 3, 4, 6], { type: 'score', category: 'yahtzee' })).toBe('捨てるならここ');
        expect(hintReason(scores, [1, 2, 3, 4, 6], { type: 'score', category: 'smallStraight' })).toBe('役がそろっている');
    });
    it('上段ボーナスを取ったあとは、残す理由にボーナスを挙げない', () => {
        const open = { ...emptyScores(), fours: 16, fives: 25, sixes: 30 };
        const keep = { type: 'roll', keep: [true, true, false, false, false] };
        expect(hintReason(open, [3, 3, 1, 5, 6], keep)).toBe('同じ目を集める');
        expect(hintReason({ ...open, sixes: null }, [3, 3, 1, 5, 6], keep)).toBe('上段ボーナスに近づく');
    });
    it('残して振る手', () => {
        const roll = (keep) => ({ type: 'roll', keep });
        expect(hintReason(scores, [2, 3, 4, 6, 6], roll([true, true, true, false, false]))).toBe('ストレートを狙う');
        expect(hintReason(scores, [6, 6, 6, 1, 2], roll([true, true, true, false, false]))).toBe('ヤッツィーを狙う');
        expect(hintReason(scores, [1, 2, 3, 4, 6], roll([false, false, false, false, false]))).toBe('全部振り直して役を狙う');
        expect(hintReason(scores, [0, 0, 0, 0, 0], roll([false, false, false, false, false]))).toBe('');
    });
});
