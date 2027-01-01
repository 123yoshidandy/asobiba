/**
 * 詰碁：全部の問題を解き直して確かめる（正しい初手が1つだけで、コウがどちらに有利でも同じ。手抜きでは成り立たない）
 */

import { describe, it, expect } from 'vitest';
import { loadProgress, saveProgress } from '../public/js/tsume-progress.js';
import { PROBLEMS } from '../public/js/tsume-data.js';
import { Problem, SIZE, BLACK, WHITE } from '../public/js/tsume.js';

const SYMMETRIES = [
    (x, y) => [x, y], (x, y) => [-x, y], (x, y) => [x, -y], (x, y) => [-x, -y],
    (x, y) => [y, x], (x, y) => [-y, x], (x, y) => [y, -x], (x, y) => [-y, -x]
];
// 8つの向きと平行移動で同じになる形は、同じ印（壁は除く）
const signature = (text) => SYMMETRIES.map((turn) => {
    const stones = [...text].map((ch, sq) => (ch === 'B' || ch === 'W' ? [...turn(sq % SIZE, Math.floor(sq / SIZE)), ch] : null)).filter(Boolean);
    const minX = Math.min(...stones.map(s => s[0]));
    const minY = Math.min(...stones.map(s => s[1]));
    return stones.map(([x, y, ch]) => `${ch}${x - minX},${y - minY}`).sort().join(' ');
}).sort()[0];

// 画面と同じ手順で進めて、黒が打った手の数を返す
function playOut(problem, key) {
    const i = problem.local(key);
    let after = problem.play(problem.start, i, BLACK);
    let moves = 1;
    while (!problem.settled(after)) {
        const reply = problem.reply(after);
        expect(reply).not.toBeNull();
        after = problem.solution(reply);
        expect(after).not.toBeNull();
        expect(++moves).toBeLessThan(8);
    }
    return moves;
}

it('同じ形がない', () => {
    const all = Object.values(PROBLEMS).flat();
    expect(new Set(all.map(p => signature(p.p))).size).toBe(all.length);
});

describe.each(Object.keys(PROBLEMS))('%s', (level) => {
    const list = PROBLEMS[level];

    it('20問ある', () => {
        expect(list).toHaveLength(20);
    });

    it.each(list.map((p, i) => [i + 1, p]))('第%i問', (number, { p, k }) => {
        const problem = new Problem(p);
        expect(problem.start.filter(v => v === 0).length).toBeLessThanOrEqual(9);
        for (let i = 0; i < problem.start.length; i++) if (problem.start[i]) expect(problem.group(problem.start, i).free).toBe(true);
        // 黒が手を抜くと、結果は逆になる
        expect(problem.wins(problem.start, WHITE, -1, false, WHITE)).toBe(!problem.kill);
        const moves = problem.moves(problem.start, BLACK, -1, -1);
        for (const koSide of [BLACK, WHITE]) {
            expect(moves.filter(m => problem.holds(m, koSide)).map(m => problem.points[m.i])).toEqual([k]);
        }
        const count = playOut(problem, k);
        expect(level).toBe(count === 1 ? 'easy' : count === 2 ? 'normal' : 'hard');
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
