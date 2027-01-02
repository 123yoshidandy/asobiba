// 「調べる」の二度押しで、同じ場所に出た「止める」を押さないこと
import { describe, it, expect, vi } from 'vitest';
import { createCardScreen } from '../public/js/card-screen.js';
import { builtinTactic } from '../public/js/cpu-tactics.js';

describe('二度押し', () => {
    it('調べ始めた直後の「止める」は受けない', () => {
        vi.useFakeTimers();
        const nodes = new Map();
        const element = () => {
            const on = {};
            return { on, innerHTML: '', textContent: '', hidden: false, addEventListener: (type, fn) => { on[type] = fn; } };
        };
        const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
        vi.stubGlobal('document', { getElementById: $ });
        vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        const screen = createCardScreen({ tactic: () => builtinTactic('sample'), options: () => '', sound() {} });
        $('card-start').on.click({ detail: 1 });
        now.mockReturnValue(1200);
        $('card-stop').on.click({ detail: 1 });
        expect($('card-stop').hidden).toBe(false);
        now.mockReturnValue(1600);
        $('card-stop').on.click({ detail: 1 });
        expect($('card-stop').hidden).toBe(true);
        screen.leave();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
});
