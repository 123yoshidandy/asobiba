// 挑戦状の窓。画面の代わりを渡し、ボタンを押したことにして表示を確かめる
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createDuelScreen } from '../public/js/duel-screen.js';
import { builtinTactic } from '../public/js/cpu-tactics.js';
import { MAX_SAVED } from '../public/js/storage.js';

describe('挑戦状の窓', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('一覧がいっぱいで保存できないときは、窓の中のボタンに出す', () => {
        const nodes = new Map();
        const element = () => {
            const listeners = {};
            return {
                innerHTML: '', textContent: '', open: false, classList: { remove() {}, toggle() {} },
                addEventListener: (type, fn) => { listeners[type] = fn; },
                showModal() { this.open = true; }, close() { this.open = false; },
                click(duel) { listeners.click({ detail: 0, target: { closest: (s) => (s === '[data-duel]' ? { dataset: { duel } } : null) } }); }
            };
        };
        const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
        vi.stubGlobal('document', { getElementById: $ });
        const screen = createDuelScreen({
            options: () => '', saved: () => false, save: () => false, sound: () => {}
        });
        screen.open(builtinTactic('sample'), 'title');
        $('duel-dialog').click('save');
        expect($('duel-buttons').innerHTML).toContain(`保存は${MAX_SAVED}個まで`);
        expect($('duel-buttons').innerHTML).toMatch(/data-duel="save" disabled/);
    });
});
