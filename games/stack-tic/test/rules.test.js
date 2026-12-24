import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, winningLine, topOf } from '../public/js/rules.js';

const P = (size, pt) => ({ type: 'place', size, pt });
const M = (from, to) => ({ type: 'move', from, to });
const run = (moves, variant = '3') => moves.reduce((s, m) => {
    expect(legalCommands(s)).toContainEqual(m);
    return applyTo(s, m);
}, createState(variant));

describe('かさね三目の決まり', () => {
    it('大きい駒は小さい駒にかぶせられる。同じ大きさと小さい駒は置けない', () => {
        const s = run([P(2, 4), P(3, 4)]);
        expect(topOf(s, 4)).toBe(23);
        expect(legalCommands(s).some(c => (c.pt ?? c.to) === 4 && c.size !== undefined)).toBe(false);
    });

    // 青の上の行は、左上の1つが赤の大きい駒の下に隠れている
    const hidden = [P(1, 6), P(1, 0), P(3, 0), P(1, 1), P(1, 7), P(2, 2)];

    it('持ち上げて相手の列が出て、崩せなければ相手の勝ち', () => {
        const next = applyTo(run(hidden), M(0, 4));
        expect(next.winner).toBe(2);
        expect(next.reason).toBe('reveal');
    });

    it('持ち上げて相手の列が出ても、行き先でその列にかぶせれば続く', () => {
        const next = applyTo(run(hidden), M(0, 1));
        expect(winningLine(next, 2)).toBeNull();
        expect(next.winner).toBe(0);
    });

    it('4×4：手持ちは空きマスへ。相手のあと1つの列にだけ、かぶせて置ける', () => {
        const state = createState('4');
        state.cells[0] = [21];
        state.cells[1] = [21];
        const covers = () => legalCommands(state).filter(c => c.type === 'place' && c.pt === 0);
        expect(covers()).toHaveLength(0);
        state.cells[2] = [21];
        expect(covers()).toEqual([P(4, 0)]);
    });
});
