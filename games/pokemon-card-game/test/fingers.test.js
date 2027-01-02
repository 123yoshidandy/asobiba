import { describe, it, expect, vi } from 'vitest';
import { bindPress } from '../public/js/ui/press.js';

globalThis.document = { addEventListener() {}, removeEventListener() {} };

describe('2本目の指', () => {
    it('カードを押している間に、ほかの指を離しても、押したことにしない', () => {
        const on = {};
        const card = { closest: () => card };
        const blank = { closest: () => null };
        const tapped = vi.fn();
        bindPress({ addEventListener: (type, f) => { on[type] = f; }, contains: () => true }, '[data-uid]', { onTap: tapped });
        const send = (type, pointerId, target) => on[type]({ pointerId, isPrimary: pointerId === 1, target, clientX: 0, clientY: 0 });
        send('pointerdown', 1, card);
        send('pointerdown', 2, blank);
        send('pointerup', 2, blank);
        expect(tapped).not.toHaveBeenCalled();
        send('pointerup', 1, card);
        expect(tapped).toHaveBeenCalledTimes(1);
    });
});
