import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const SOURCE = fs.readFileSync(path.join(import.meta.dirname, '../src/pwa.js'), 'utf8');

// pwa.js を、結果の窓が1つだけある偽の document で動かす。時刻は clock.now
function load() {
    const clock = { now: 1000 };
    const clicks = [];
    let observe = null;
    const dialog = {
        nodeName: 'DIALOG',
        open: false,
        getClientRects: () => (dialog.open ? [{}] : []),
        contains: (other) => other === dialog,
        closest: () => dialog
    };
    const root = { prepend: () => {}, contains: () => true };
    const document = {
        head: root,
        documentElement: root,
        getElementById: () => null,
        createElement: () => ({}),
        querySelectorAll: () => [dialog],
        addEventListener: (type, fn, capture) => { if (type === 'click' && capture) clicks.push(fn); }
    };
    class MutationObserver {
        constructor(callback) { observe = callback; }
        observe() {}
    }
    const context = {
        document, MutationObserver, Element: class {}, performance: { now: () => clock.now },
        getComputedStyle: () => ({ visibility: 'visible' }), globalThis: null, location: { protocol: 'https:', pathname: '/' }, navigator: {}
    };
    context.globalThis = context;
    vm.runInNewContext(SOURCE, context);
    const change = (open) => {
        dialog.open = open;
        observe([{ type: 'attributes', target: dialog }]);
    };
    // 押して、捨てられたら true
    const click = ({ detail = 1, target = dialog } = {}) => {
        let blocked = false;
        clicks.forEach((fn) => fn({ detail, target, preventDefault() {}, stopImmediatePropagation() { blocked = true; } }));
        return blocked;
    };
    return { clock, change, click };
}

describe('結果の窓が開いた直後の押し（#308）', () => {
    it('開いて 400ms の間は捨てて、そのあとは通す', () => {
        const { clock, change, click } = load();
        change(true);
        clock.now += 399;
        expect(click()).toBe(true);
        clock.now += 1;
        expect(click()).toBe(false);
    });

    it('開いたまま描き直しても、待ちは延びない。閉じて開き直すと、また待つ', () => {
        const { clock, change, click } = load();
        change(true);
        clock.now += 300;
        change(true);
        clock.now += 100;
        expect(click()).toBe(false);
        change(false);
        change(true);
        expect(click()).toBe(true);
    });

    it('キーボードの操作（detail が 0）と、窓の外の押しは通す', () => {
        const { change, click } = load();
        change(true);
        expect(click({ detail: 0 })).toBe(false);
        expect(click({ target: { closest: () => null } })).toBe(false);
    });
});
