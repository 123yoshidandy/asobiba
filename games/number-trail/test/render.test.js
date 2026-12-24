import { describe, it, expect } from 'vitest';
import { render } from '../public/js/puzzles/number-trail/render.js';

// 画面のコードを読むための、最小の代わりの DOM
function node(tag) {
    const n = {
        tag, attrs: {}, dataset: {}, style: {}, children: [], listeners: {}, textContent: '', className: '', rect: { left: 0, top: 0, width: 0, height: 0 },
        setAttribute(key, value) { n.attrs[key] = String(value); if (key.startsWith('data-')) n.dataset[key.slice(5)] = String(value); },
        getAttribute: key => n.attrs[key],
        append(...list) { n.children.push(...list); },
        replaceChildren(...list) { n.children = list; },
        addEventListener(type, fn) { n.listeners[type] = fn; },
        getBoundingClientRect: () => n.rect,
        remove() {}
    };
    n.classList = { add() {}, remove() {}, toggle() {} };
    return n;
}
globalThis.document = { getElementById: () => null, head: node('head'), createElement: node, createElementNS: (_, tag) => node(tag) };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const all = (n) => [n, ...(n.children ?? []).filter(c => typeof c === 'object').flatMap(all)];
const byClass = (root, name) => all(root).find(n => (n.attrs.class ?? n.className).split(' ').includes(name));
const byText = (root, text) => all(root).find(n => n.tag === 'button' && n.children[0] === text);
const click = (n) => n.listeners.click({});

describe('数字の道の画面', () => {
    it('メモがいっぱいのマスには、理由を出して足さない', () => {
        const box = node('div');
        const inputs = [];
        const givens = [1, 0, 0, 0, 0, 0, 0, 0, 9];
        const notes = givens.map((_, i) => (i === 4 ? [3, 4, 5, 6] : []));
        render(box, { size: 3, givens }, { values: givens.slice(), notes }, { onInput: input => inputs.push(input) });
        click(byText(box, 'メモ'));
        const board = byClass(box, 'trail').children[0];
        board.rect = { left: 0, top: 0, width: 312, height: 312 };
        board.listeners.pointerdown({ button: 0, clientX: 156, clientY: 156, preventDefault() {} });
        expect(inputs).toEqual([]);
        expect(byClass(box, 'trail-note').textContent).toBe('メモは1マスに4つまでです');
    });
});
