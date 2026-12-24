import { describe, it, expect } from 'vitest';
import { render } from '../public/js/puzzles/one-stroke/render.js';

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

describe('一筆書きの画面', () => {
    it('線の先とつながらない点を押すと、続ける場所を知らせる', () => {
        const box = node('div');
        const puzzle = { width: 3, height: 3, edges: [[0, 1], [1, 2], [2, 5], [5, 8]] };
        render(box, puzzle, { paths: [[0, 1]] });
        const board = byClass(box, 'ostroke').children[0];
        board.rect = { left: 0, top: 0, width: 290, height: 290 };
        // 右下の点（列2・行2）。点の間隔は 100、外の余白は 45
        board.listeners.pointerdown({ button: 0, clientX: 245, clientY: 245, preventDefault() {} });
        expect(byClass(box, 'note').textContent).toBe('線の先（丸い輪）から続けます');
    });
});
