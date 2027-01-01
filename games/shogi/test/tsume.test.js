/**
 * 詰将棋：全部の問題を解き直して確かめる（ちょうどの手数で詰み、最初の手が1つだけ）
 */

import { describe, it, expect } from 'vitest';
import { loadProgress, saveProgress } from '../public/js/tsume-progress.js';
import { Position, GOTE, SENTE, OU, FU, typeOf, sideOf, colOf, deadEnd } from '../public/js/rules.js';
import { PROBLEMS } from '../public/js/tsume-data.js';
import { canMate, winningMoves, attackerMove, defenderMove, mated, isMate } from '../public/js/tsume.js';

describe.each(Object.keys(PROBLEMS).map(Number))('%i手詰', (length) => {
    const list = PROBLEMS[length];
    const moves = (length + 1) / 2;

    it('20問あり、同じ局面がない', () => {
        expect(list).toHaveLength(20);
        expect(new Set(list.map(p => p.p)).size).toBe(list.length);
    });

    it.each(list.map((p, i) => [i + 1, p]))('第%i問', (number, { p, k }) => {
        const pos = Position.fromSfen(p);
        expect(pos.side).toBe(SENTE);
        expect(pos.kings[SENTE]).toBe(-1);
        expect(pos.inCheck(GOTE)).toBe(false);
        // 二歩・行き所のない駒がない
        const pawns = new Set();
        pos.board.forEach((piece, sq) => {
            if (!piece) return;
            expect(deadEnd(sideOf(piece), typeOf(piece), sq)).toBe(false);
            if (typeOf(piece) !== FU) return;
            const file = `${sideOf(piece)}:${colOf(sq)}`;
            expect(pawns.has(file)).toBe(false);
            pawns.add(file);
        });
        // 玉方の持ち駒は、残りの全部
        const total = [0, 18, 4, 4, 4, 4, 2, 2];
        for (const piece of pos.board) {
            if (piece && typeOf(piece) !== OU) total[typeOf(piece) > OU ? typeOf(piece) - OU : typeOf(piece)]--;
        }
        for (let t = 1; t < OU; t++) expect(pos.hands[SENTE][t] + pos.hands[GOTE][t]).toBe(total[t]);

        if (moves > 1) expect(canMate(pos, moves - 1)).toBe(false);
        expect(winningMoves(pos, moves)).toEqual([k]);
    }, 60000);

    // 画面と同じ手順（玉方はいちばん長くなる手）で、詰みまで進む
    it('どの問題も詰みまで指せる', () => {
        for (const { p } of list) {
            const pos = Position.fromSfen(p);
            for (let left = moves; left > 0; left--) {
                const move = attackerMove(pos, left);
                expect(move).not.toBeNull();
                pos.make(move);
                expect(pos.inCheck() && mated(pos, left - 1)).toBe(true);
                if (isMate(pos)) break;
                pos.make(defenderMove(pos, left - 1));
            }
            expect(isMate(pos)).toBe(true);
        }
    }, 60000);
});

describe('解いた記録', () => {
    it('2つのタブで解いても、あとから保存した側がもう一方の印を消さない', () => {
        const map = new Map();
        const before = globalThis.localStorage;
        globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
        try {
            const a = loadProgress();
            const b = loadProgress();
            a.solved.add('q1');
            saveProgress(a);
            b.solved.add('q2');
            saveProgress(b);
            expect([...loadProgress().solved].sort()).toEqual(['q1', 'q2']);
        } finally {
            globalThis.localStorage = before;
        }
    });
});
