import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり（名前ごとに同じ部品を返す）
const el = () => ({ hidden: false, open: false, textContent: '', innerHTML: '', className: '', title: '', style: {}, showModal() {}, addEventListener() {} });
const parts = new Map();
const find = (key) => parts.get(key) ?? parts.set(key, el()).get(key);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: find, querySelector: (s) => find(s.replace(/^#/, '')), querySelectorAll: () => [], documentElement: el(), head: el(), body: el() };
const { default: UI } = await import('../public/js/ui.js');

describe('観戦の得点の文（ティチュー）', () => {
    it('得点板・終局の窓が「あなた」「相手」と呼ばない', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            view: { seat: null, phase: 'end', winner: 0, round: 2, target: 1000, scores: [1010, 300], rounds: [], players: ['あ', 'い', 'う', 'え'].map(name => ({ name })) }
        });
        ui.renderScore();
        ui.showResult();
        const shown = ['scoreboard', 'result-title', 'result-rounds'].map(id => find(id).innerHTML + find(id).textContent).join('');
        expect(shown).not.toMatch(/あなた|相手|味方/);
        expect(find('result-title').textContent).toBe('あ・うの勝ち');
    });
});
