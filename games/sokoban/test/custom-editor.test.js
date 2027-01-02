// 「面を作る」の窓。画面の代わりを渡して、読み込み（不正な文字）・作って保存・消すを確かめる
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createMemoryStorage } from 'test-kit/resume.js';
import { loadStages, encodeStage } from '../public/js/custom-stage.js';

function element(tag = 'div') {
    const listeners = {};
    const found = new Map();
    const node = {
        tag, children: [], dataset: {}, style: {}, className: '', textContent: '', value: '', open: false,
        append(...list) { node.children.push(...list); },
        replaceChildren(...list) { node.children = list; },
        setAttribute(key, value) { if (key.startsWith('data-')) node.dataset[key.slice(5)] = String(value); else node[key] = value; },
        addEventListener(type, fn) { listeners[type] = fn; },
        querySelector(selector) { return found.get(selector) ?? found.set(selector, element()).get(selector); },
        contains: () => true, setPointerCapture() {}, select() {},
        showModal() { node.open = true; }, close() { node.open = false; listeners.close?.(); },
        fire(type, event = {}) { return listeners[type]?.({ preventDefault() {}, ...event }); }
    };
    return node;
}
const walk = node => [node, ...(node.children ?? []).flatMap(child => (typeof child === 'object' ? walk(child) : []))];

describe('面を作る窓', () => {
    const opener = element('button');
    const body = element('body');
    let dialog;
    let pointed = null;
    const all = () => walk(dialog.querySelector('.custom-body'));
    const button = text => all().find(n => n.tag === 'button' && n.textContent === text);
    const message = () => all().find(n => n.className === 'msg').textContent;

    beforeAll(async () => {
        vi.stubGlobal('localStorage', createMemoryStorage());
        vi.stubGlobal('MutationObserver', class { observe() {} });
        vi.stubGlobal('document', {
            body, head: element('head'),
            createElement: element,
            getElementById: id => (id === 'open-custom' ? opener : null),
            elementFromPoint: () => pointed,
            querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
        });
        await import('../public/js/custom-editor.js');
        opener.fire('click');
        dialog = body.children[0];
    });
    afterAll(() => vi.unstubAllGlobals());

    const load = text => {
        all().find(n => n.tag === 'input').value = text;
        button('読み込む').fire('click');
    };

    it('不正な文字は断り、正しい面は保存して、同じ面は足さない', () => {
        expect(dialog.open).toBe(true);
        load('でたらめ');
        expect(message()).toBe('面の文字ではありません');
        load(encodeStage(['#####', '#   #', '#   #', '#   #', '#####']));
        expect(message()).toBe('自分を1つ置いてください');
        const code = encodeStage(['#####', '#@$.#', '#   #', '#   #', '#####']);
        load(code);
        expect(loadStages()).toEqual([{ code, best: null }]);
        load(code);
        expect(loadStages()).toHaveLength(1);
    });

    it('マスを塗って面を作り、確かめて保存する。消すのは2回押してから', () => {
        button('新しく作る').fire('click');
        button('確かめて保存').fire('click');
        expect(message()).toBe('自分を1つ置いてください');
        const grid = all().find(n => n.className === 'edit-grid');
        const paint = (tool, r, c) => {
            button(tool).fire('click');
            pointed = grid.children.find(n => n.dataset.r === String(r) && n.dataset.c === String(c));
            grid.fire('pointerdown', { pointerId: 1 });
            grid.fire('pointerup');
        };
        paint('自分', 2, 1);
        paint('荷物', 2, 2);
        paint('置き場', 2, 3);
        button('確かめて保存').fire('click');
        expect(loadStages()).toHaveLength(2);

        button('消す').fire('click');
        expect(loadStages()).toHaveLength(2);
        button('もう一度で消す').fire('click');
        expect(loadStages()).toHaveLength(1);
    });

    it('端末に書けないときは、読み込んでも消しても、できたと出さない', () => {
        const write = localStorage.setItem;
        localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
        load(encodeStage(['######', '#@$. #', '#    #', '#    #', '######']));
        expect(message()).toBe('端末に保存できませんでした');
        button('消す').fire('click');
        button('もう一度で消す').fire('click');
        localStorage.setItem = write;
        expect(message()).toBe('端末に保存できませんでした');
    });
});
