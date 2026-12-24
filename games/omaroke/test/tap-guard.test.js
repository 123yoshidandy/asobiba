import { describe, it, expect } from 'vitest';
import { tooSoon, questionKey, TAP_GUARD_MS } from '../public/js/tap-guard.js';

describe('二度押しの守り', () => {
    it('直後の指の click だけを無視する。キーボードと、間を置いた click は通す', () => {
        expect(tooSoon(1, 0)).toBe(true);
        expect(tooSoon(2, TAP_GUARD_MS - 1)).toBe(true);
        expect(tooSoon(0, 0)).toBe(false);
        expect(tooSoon(1, TAP_GUARD_MS)).toBe(false);
    });

    it('2回目の攻撃は、別の問いとして数える。聞かれていなければ空', () => {
        const view = { myAction: true, logTotal: 5, prompt: { kind: 'dodge', hit: 0 } };
        expect(questionKey(view)).not.toBe(questionKey({ ...view, prompt: { kind: 'dodge', hit: 1 } }));
        expect(questionKey(view)).toBe(questionKey({ ...view }));
        expect(questionKey({ ...view, myAction: false })).toBe('');
        expect(questionKey({ ...view, prompt: null })).toBe('');
    });
});
