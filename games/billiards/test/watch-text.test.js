import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり（名前ごとに同じ部品を返す）
const el = () => ({ hidden: false, open: false, textContent: '', innerHTML: '', className: '', title: '', style: {}, showModal() {}, addEventListener() {} });
const parts = new Map();
const find = (key) => parts.get(key) ?? parts.set(key, el()).get(key);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: find, querySelector: (s) => find(s.replace(/^#/, '')), querySelectorAll: () => [], documentElement: el(), head: el(), body: el() };
const { default: UI } = await import('../public/js/ui.js');

describe('観戦の知らせ（ビリヤード）', () => {
    it('スヌーカーのファウルの点は、もらう人の名前で出る', () => {
        let text = '';
        const ui = Object.assign(Object.create(UI.prototype), { view: { seat: null, players: [{ name: 'あお' }, { name: 'あか' }] }, callout: (t) => { text = t; } });
        ui.announce({ seat: 0, variant: 'snooker', foul: 'miss', penalty: 4 });
        expect(text).toContain('あかに4点');
        expect(text).not.toContain('あなた');
    });
});
