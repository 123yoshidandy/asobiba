import { describe, it, expect } from 'vitest';
import { render } from '../public/js/puzzles/binary-grid/render.js';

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

describe('ゼロイチならべの画面', () => {
    it('数字の入ったマスにメモしようとすると、理由が残る', () => {
        const box = node('div');
        const puzzle = { size: 2, givens: [0, 0, 0, 0] };
        render(box, puzzle, { values: [1, 0, 0, 0], notes: [0, 0, 0, 0] });
        click(byText(box, 'メモ'));
        const board = byClass(box, 'bg01').children[0];
        board.listeners.pointerdown({ button: 0, target: byClass(box, 'cell'), preventDefault() {} });
        expect(byClass(box, 'bg01-note').textContent).toBe('数字が入っています。消すとメモできます');
    });
});
