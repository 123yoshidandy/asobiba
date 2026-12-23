import { describe, it, expect } from 'vitest';
import {
    createState, target, legalMoves, capturesAt, applyMove, ringOf, isSafeRing, RING, GOAL, YARD, SEAT_COLORS
} from '../public/js/rules.js';
import { needsConfirm } from '../public/js/art.js';

const state2 = () => createState({ n: 2, first: 0 }); // 席0＝赤（色0）、席1＝黄（色2）

describe('盤と進み方', () => {
    it('外周は 52 マスで、色の出口は 13 マスおき。安全なのは出口と、そこから 8 先の星', () => {
        expect(RING).toBe(52);
        expect([0, 1, 2, 3].map(c => ringOf(c, 0))).toEqual([0, 13, 26, 39]);
        const safe = Array.from({ length: RING }, (_, i) => i).filter(isSafeRing);
        expect(safe).toEqual([0, 8, 13, 21, 26, 34, 39, 47]);
    });

    it('2人は向かい合い、3人・4人は順に色が付く', () => {
        expect(SEAT_COLORS[2]).toEqual([0, 2]);
        expect(createState({ n: 4, first: 0 }).colors).toEqual([0, 1, 2, 3]);
    });

    it('陣地の駒は 6 のときだけ出られ、出口（0）に着く', () => {
        expect([1, 2, 3, 4, 5].map(d => target(YARD, d))).toEqual(Array(5).fill(null));
        expect(target(YARD, 6)).toBe(0);
    });

    it('ぴったりでなければゴールに入れない。設定でぴったりでなくても入れる', () => {
        expect(target(53, 3)).toBe(GOAL);
        expect(target(53, 4)).toBe(null);
        expect(target(53, 4, { looseGoal: true })).toBe(GOAL);
        expect(target(GOAL, 1, { looseGoal: true })).toBe(null);
    });
});

describe('取る', () => {
    it('同じマスにいる相手の駒は陣地へ戻る。複数いたら、すべて戻る', () => {
        const s = state2();
        // 赤（色0）の p=20 は外周 20。黄（色2）の外周 20 は p=46
        s.pieces[0][0] = 18;
        s.pieces[1][0] = 46;
        s.pieces[1][1] = 46;
        const moves = legalMoves(s, 0, 2);
        const m = moves.find(x => x.piece === 0);
        expect(m.captures).toEqual([{ seat: 1, piece: 0 }, { seat: 1, piece: 1 }]);
        applyMove(s, 0, 0, m.to);
        expect(s.pieces[0][0]).toBe(20);
        expect(s.pieces[1].slice(0, 2)).toEqual([YARD, YARD]);
    });

    it('安全なマス（出口・星）では取れない。自分の駒は取らない', () => {
        const s = state2();
        s.pieces[0][0] = 5;
        s.pieces[1][0] = 34; // 黄の p=34 は外周 (26+34)%52 = 8（星）
        expect(capturesAt(s, 0, 8)).toEqual([]);
        s.pieces[0][1] = 9;
        s.pieces[1][1] = 35; // 外周 9
        expect(capturesAt(s, 0, 9)).toEqual([{ seat: 1, piece: 1 }]);
        s.pieces[0][2] = 12;
        expect(capturesAt(s, 0, 12)).toEqual([]);
    });

    it('ゴール前の道（51〜55）では取らない・取られない', () => {
        const s = state2();
        s.pieces[0][0] = 40;
        s.pieces[1][0] = 52;
        expect(capturesAt(s, 0, 52)).toEqual([]);
        expect(capturesAt(s, 1, 40)).toEqual([]); // 黄の 40 は外周 14、赤の 40 は外周 40：別のマス
    });
});

describe('押し間違えやすい駒', () => {
    const players = pieces => [{ color: 0, pieces }, { color: 2, pieces: [YARD, YARD, YARD, YARD] }];
    const moves = (...list) => list.map(([piece, from]) => ({ piece, from }));

    it('別のマスの動かせる駒が2マス以内にあれば、確かめる', () => {
        const near = players([1, 3, YARD, YARD]);
        expect(needsConfirm(near, 0, moves([0, 1], [1, 3]), 0)).toBe(true);
        expect(needsConfirm(near, 0, moves([0, 1], [1, 3]), 1)).toBe(true);
    });

    it('離れている・同じマス・動かせない駒しか近くにないときは、確かめない', () => {
        expect(needsConfirm(players([1, 30, YARD, YARD]), 0, moves([0, 1], [1, 30]), 0)).toBe(false);
        expect(needsConfirm(players([1, 1, YARD, YARD]), 0, moves([0, 1], [1, 1]), 0)).toBe(false);
        expect(needsConfirm(players([1, 2, 30, YARD]), 0, moves([0, 1], [2, 30]), 0)).toBe(false);
    });
});
