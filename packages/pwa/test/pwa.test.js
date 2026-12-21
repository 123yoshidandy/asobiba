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

describe('「最近遊んだゲーム」の印（#173）', () => {
    const memory = (initial = null) => {
        const data = new Map(initial === null ? [] : [['portal.recent', initial]]);
        return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data };
    };

    it('ゲーム名は、ページの場所（…/<ゲーム>/・…/<ゲーム>/index.html）から取る。取れなければ null', () => {
        const { Pwa } = load();
        expect(Pwa.gameFromPath('/asobiba/azul/')).toBe('azul');
        expect(Pwa.gameFromPath('/asobiba/card-golf/index.html')).toBe('card-golf');
        expect(Pwa.gameFromPath('/azul')).toBe('azul');
        expect(Pwa.gameFromPath('/')).toBeNull();
        expect(Pwa.gameFromPath('/index.html')).toBeNull();
    });

    it('印を付けると、portal.recent に { game, at } を新しい順で書き、同じゲームは1つだけにする', () => {
        const { Pwa } = load();
        const storage = memory(JSON.stringify([{ game: 'azul', at: 100 }, { game: 'go', at: 50 }]));
        expect(Pwa.markPlayStarted('go', { storage, now: () => 200 })).toBe(true);
        expect(JSON.parse(storage.data.get('portal.recent'))).toEqual([{ game: 'go', at: 200 }, { game: 'azul', at: 100 }]);
    });

    it('20本までに切り、壊れた保存は作り直し、書けなくても投げない', () => {
        const { Pwa } = load();
        const many = JSON.stringify(Array.from({ length: 25 }, (_, i) => ({ game: 'g' + i, at: i })));
        const storage = memory(many);
        Pwa.markPlayStarted('new', { storage, now: () => 1000 });
        const list = JSON.parse(storage.data.get('portal.recent'));
        expect(list).toHaveLength(20);
        expect(list[0]).toEqual({ game: 'new', at: 1000 });
        const broken = memory('{oops');
        expect(Pwa.markPlayStarted('azul', { storage: broken, now: () => 5 })).toBe(true);
        expect(JSON.parse(broken.data.get('portal.recent'))).toEqual([{ game: 'azul', at: 5 }]);
        expect(Pwa.markPlayStarted('azul', { storage: { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } } })).toBe(false);
        expect(Pwa.markPlayStarted(null, { storage })).toBe(false);
    });
});
