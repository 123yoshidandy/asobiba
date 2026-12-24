import { describe, it, expect } from 'vitest';
import { blockedReason, GOAL, YARD } from '../public/js/rules.js';
import { lastMoveOf, stuckOf } from '../public/js/game.js';

describe('動かせない理由', () => {
    it('陣地・ゴール済み・目が大きすぎる駒を言い分ける', () => {
        expect(blockedReason(YARD, 4)).toBe('出すには6が必要です');
        expect(blockedReason(GOAL, 4)).toBe('ゴールしています');
        expect(blockedReason(GOAL - 3, 4)).toBe('ぴったりの目が必要です（あと3）');
    });
});

describe('盤に出す出来事', () => {
    const events = [
        { seq: 1, type: 'move', seat: 1, piece: 0, from: YARD, to: 0 },
        { seq: 2, type: 'roll', seat: 0, dice: 4 },
        { seq: 3, type: 'stuck', seat: 0 }
    ];

    it('動かせる駒がないときの席と目、直前の駒の動きを取り出す', () => {
        expect(stuckOf(events)).toEqual({ seat: 0, dice: 4 });
        expect(lastMoveOf(events).seq).toBe(1);
        expect(stuckOf(events.slice(0, 2))).toBeNull();
        expect(lastMoveOf([])).toBeNull();
    });
});
