import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, ringMoves, rowsOf, NEXT, POINTS, WINDOWS, poolLeft, MARKERS } from '../public/js/rules.js';

// まっすぐ右へ続く点
const line = (from, n, d = 0) => {
    const list = [from];
    while (list.length < n && list[list.length - 1] >= 0) list.push(NEXT[list[list.length - 1]][d]);
    return list;
};
const longest = () => [...Array(POINTS).keys()].find(pt => line(pt, 8).every(p => p >= 0));
const state = (values, extra = {}) => {
    const s = { ...createState(), phase: 'move', ...extra };
    s.pts = createState().pts;
    Object.entries(values).forEach(([pt, v]) => { s.pts[pt] = v; });
    return s;
};

describe('YINSHの決まり', () => {
    it('盤は85点。輪を5つずつ置くと、動かす番になる', () => {
        expect(POINTS).toBe(85);
        expect(WINDOWS.every(row => row.length === 5)).toBe(true);
        let s = createState();
        for (let i = 0; i < 10; i++) s = applyTo(s, legalCommands(s)[i * 7]);
        expect(s.phase).toBe('move');
        expect(s.turn).toBe(1);
    });

    it('印を飛び越えたら直後の空きで止まり、飛び越えた印は裏返る。輪は越えられない', () => {
        const [a, b, c, d, e, f] = line(longest(), 8);
        const s = state({ [a]: 1, [c]: 4, [d]: 3, [f]: 2 });
        const moves = ringMoves(s, a);
        expect(moves).toContain(b);
        expect(moves).toContain(e);
        expect(moves).not.toContain(f);
        const next = applyTo(s, { type: 'move', from: a, to: e });
        expect([next.pts[a], next.pts[c], next.pts[d], next.pts[e]]).toEqual([3, 3, 4, 1]);
        expect(poolLeft(next)).toBe(MARKERS - 3);
    });

    it('両方の5つができたら、手を打った人が先に取り、次に相手が取って相手の番になる', () => {
        const rows = WINDOWS.filter(w => w.every(pt => pt < 40));
        const whiteRow = rows[0];
        const blackRow = WINDOWS.find(w => w.every(pt => pt > 45));
        const values = Object.fromEntries([...whiteRow.map(pt => [pt, 3]), ...blackRow.map(pt => [pt, 4])]);
        const free = [...Array(POINTS).keys()].filter(pt => !values[pt]);
        const s = state({ ...values, [free[0]]: 1, [free[1]]: 2 }, { phase: 'row', turn: 1, mover: 1 });
        const mine = legalCommands(s)[0];
        const after = applyTo(s, mine);
        expect(after.turn).toBe(2);
        expect(after.phase).toBe('row');
        const done = applyTo(after, legalCommands(after)[0]);
        expect(done.removed).toEqual([1, 1]);
        expect(rowsOf(done, 2)).toHaveLength(0);
    });

    it('6つ並びは、続く5つを選ぶ。1回で勝つ遊び方は、取ったら勝ち', () => {
        const six = line(longest(), 6);
        const s = state(Object.fromEntries([...six.map(pt => [pt, 3])]), { phase: 'row', target: 1 });
        const ring = [...Array(POINTS).keys()].find(pt => !six.includes(pt));
        s.pts[ring] = 1;
        expect(legalCommands(s)).toHaveLength(2);
        expect(applyTo(s, legalCommands(s)[0]).winner).toBe(1);
    });
});
