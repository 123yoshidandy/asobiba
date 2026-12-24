import { describe, it, expect } from 'vitest';
import { render } from '../public/js/puzzles/dot-numbers/render.js';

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

describe('白丸と黒丸の画面', () => {
    it('マスを選ばずに数字を押すと、理由を出す', () => {
        const box = node('div');
        const puzzle = { size: 4, givens: new Array(16).fill(0), right: new Array(16).fill(0), down: new Array(16).fill(0) };
        render(box, puzzle, { values: new Array(16).fill(0), notes: puzzle.givens.map(() => []) });
        click(byText(box, '1'));
        expect(byClass(box, 'kropki-note').textContent).toBe('先にマスを押して選びます');
    });
});
