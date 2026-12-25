// 描き直しの差：新しく出たものと、値が変わったものだけを動かす
import { describe, expect, it, vi } from 'vitest';
import { animateDiff, snapshot } from '../src/anim.js';

vi.mock('../../motion/src/motion.js', () => ({ enabled: () => true, rectOf: () => ({}), popIn: () => {}, pulse: () => {} }));

const rootOf = (values) => ({ querySelectorAll: () => Object.entries(values).map(([key, textContent]) => ({ dataset: { key }, textContent })) });

describe('差の動き', () => {
    it('変わった数を返し、前の画面がなければ何もしない', () => {
        const before = snapshot(rootOf({ a: '1', b: '2' }), '[data-key]');
        const enter = vi.fn();
        const change = vi.fn();
        expect(animateDiff(before, rootOf({ a: '1', b: '3', c: '4' }), '[data-key]', { enter, change })).toBe(2);
        expect(enter.mock.calls.map((call) => call[1])).toEqual(['c']);
        expect(change.mock.calls.map((call) => call[1])).toEqual(['b']);
        expect(animateDiff(null, rootOf({ a: '1' }), '[data-key]')).toBe(0);
    });
});
