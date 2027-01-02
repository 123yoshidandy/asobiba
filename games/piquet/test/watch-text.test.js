import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり（名前ごとに同じ部品を返す）
const el = () => ({ hidden: false, open: false, textContent: '', innerHTML: '', className: '', title: '', style: {}, showModal() {}, addEventListener() {} });
const parts = new Map();
const find = (key) => parts.get(key) ?? parts.set(key, el()).get(key);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: find, querySelector: (s) => find(s.replace(/^#/, '')), querySelectorAll: () => [], documentElement: el(), head: el(), body: el() };
const { default: UI } = await import('../public/js/ui.js');

describe('観戦の宣言の帯（ピケ）', () => {
    it('勝った人の名前で出る', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            view: { you: null, players: [{ name: 'あお' }, { name: 'あか' }] },
            display: { declaration: { results: [{ cat: 'point', winner: 0, points: 5 }] } }
        });
        ui.renderDecl();
        expect(find('decl').innerHTML).toContain('あお +5');
        expect(find('decl').innerHTML).not.toContain('相手');
    });
});
