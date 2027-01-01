/**
 * 詰めチェス：全部の問題を解き直して確かめる（ちょうどの手数で詰み、最初の手が1つだけ）
 */

import { describe, it, expect } from 'vitest';
import { loadProgress, saveProgress } from '../public/js/tsume-progress.js';
import { Position, WHITE, BLACK, moveToUci } from '../public/js/rules.js';
import { PROBLEMS } from '../public/js/tsume-data.js';
import { canMate, winningMoves, defenderMove, attackerMove, mated } from '../public/js/tsume.js';

describe.each(Object.keys(PROBLEMS).map(Number))('%i手詰め', (length) => {
    const list = PROBLEMS[length];

    it('20問あり、同じ局面がない', () => {
        expect(list).toHaveLength(20);
        expect(new Set(list.map(p => p.p)).size).toBe(list.length);
    });

    it.each(list.map((p, i) => [i + 1, p]))('第%i問', (number, { p, k }) => {
        const pos = new Position(p);
        expect(pos.turn).toBe(WHITE);
        expect(pos.inCheck()).toBe(false);
        expect(pos.attacked(pos.kings[BLACK], WHITE)).toBe(false);
        if (length > 1) expect(canMate(pos, length - 1)).toBe(false);
        expect(winningMoves(pos, length).map(moveToUci)).toEqual([k]);
    }, 60000);

    // 画面と同じ手順（黒はいちばん長くなる手）で、詰みまで進む
    it('第1問を詰みまで指せる', () => {
        const pos = new Position(list[0].p);
        for (let left = length; left > 0; left--) {
            const move = attackerMove(pos, left);
            expect(move).not.toBeNull();
            pos.make(move);
            expect(mated(pos, left - 1)).toBe(true);
            if (!pos.legalMoves().length) break;
            pos.make(defenderMove(pos, left - 1));
        }
        expect(pos.legalMoves()).toHaveLength(0);
        expect(pos.inCheck()).toBe(true);
    });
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
