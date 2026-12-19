import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const SOURCE = fs.readFileSync(path.join(import.meta.dirname, '../src/pwa.js'), 'utf8');

// pwa.js を、偽の document で動かす（head に入った style と、contextmenu の拾い方を見る）
function load({ coarse = true } = {}) {
    const prepended = [];
    const listeners = {};
    const head = { prepend: (node) => prepended.push(node) };
    const document = {
        head,
        documentElement: head,
        getElementById: (id) => prepended.find((node) => node.id === id) ?? null,
        createElement: () => ({}),
        addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); }
    };
    class FakeElement {}
    const context = { document, Element: FakeElement, matchMedia: () => ({ matches: coarse }), globalThis: null, location: { protocol: 'https:' }, navigator: {} };
    context.globalThis = context;
    vm.runInNewContext(SOURCE, context);
    const target = (selectable) => Object.assign(new FakeElement(), { closest: () => (selectable ? {} : null) });
    const contextmenu = (selectable) => {
        const event = { target: target(selectable), prevented: false, preventDefault() { this.prevented = true; } };
        listeners.contextmenu.forEach((fn) => fn(event));
        return event.prevented;
    };
    return { Pwa: context.Pwa, prepended, contextmenu };
}

describe('タッチの CSS（#154・#155・#160）', () => {
    it('読み込むと、head の先頭に style を1つだけ入れる', () => {
        const { prepended } = load();
        expect(prepended).toHaveLength(1);
        expect(prepended[0].id).toBe('pwa-touch-style');
        expect(prepended[0].textContent).toBe(load().Pwa.touchStyle);
    });

    it('ダブルタップの拡大を止め（touch-action: manipulation）、詳しさ 0 にしてゲームの CSS を優先する', () => {
        expect(load().Pwa.touchStyle).toMatch(/:where\(\*\)\s*\{\s*touch-action:\s*manipulation/);
    });

    it('iOS 用に、接頭辞付きで選択と長押しのメニューを止める', () => {
        const css = load().Pwa.touchStyle;
        expect(css).toMatch(/:where\(html\)\s*\{[^}]*-webkit-user-select:\s*none[^}]*user-select:\s*none[^}]*-webkit-touch-callout:\s*none/);
    });

    it('入力欄・コピーしたい文字は、選べるままにする', () => {
        const css = load().Pwa.touchStyle;
        const rule = css.match(/\n\s*([^{\n]*\.selectable[^{]*)\{([^}]*)\}/);
        expect(rule[2]).toMatch(/-webkit-user-select:\s*text/);
        for (const selector of ['input', 'textarea', '[contenteditable]', '.selectable', '[data-selectable]', '.share-text', '.share-url']) expect(rule[1]).toContain(selector);
    });

    it('指で触る端末では、長押しのメニューを止める。ただし選べる要素では止めない', () => {
        const { contextmenu } = load({ coarse: true });
        expect(contextmenu(false)).toBe(true);
        expect(contextmenu(true)).toBe(false);
    });

    it('マウスの端末では、右クリックのメニューを止めない', () => {
        expect(load({ coarse: false }).contextmenu(false)).toBe(false);
    });
});
