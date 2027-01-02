// 試合の流れのグラフは、2本目の指で時刻が飛ばない
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createFlowScreen } from '../public/js/flow-screen.js';
import { builtinTactic } from '../public/js/cpu-tactics.js';
import { ENGINE_VERSION } from '../public/js/battle.js';

afterEach(() => vi.unstubAllGlobals());

describe('試合の流れ', () => {
    it('なぞっている間の2本目の指は、時刻を動かさない', () => {
        const nodes = new Map();
        const element = () => {
            const on = {};
            return {
                on, innerHTML: '', textContent: '', value: '', max: '', open: false, style: {},
                addEventListener: (type, fn) => { on[type] = fn; }, showModal() { this.open = true; }, close() { this.open = false; },
                querySelector: () => ({ getBoundingClientRect: () => ({ left: 0, width: 300 }) }), querySelectorAll: () => []
            };
        };
        const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
        vi.stubGlobal('document', { getElementById: $ });
        const tactic = builtinTactic('sample');
        createFlowScreen({ sound() {} }).open({ record: { seed: 1, tactics: [tactic, tactic], engine: ENGINE_VERSION }, names: ['a', 'b'] });
        const chart = $('flow-chart').on;
        chart.pointerdown({ pointerId: 1, isPrimary: true, clientX: 30, buttons: 1 });
        const at = $('flow-time').value;
        chart.pointerdown({ pointerId: 2, isPrimary: false, clientX: 280, buttons: 1 });
        chart.pointermove({ pointerId: 2, isPrimary: false, clientX: 250, buttons: 1 });
        expect($('flow-time').value).toBe(at);
        chart.pointermove({ pointerId: 1, isPrimary: true, clientX: 150, buttons: 1 });
        expect($('flow-time').value).not.toBe(at);
    });
});
