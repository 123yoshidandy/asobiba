import { describe, it, expect } from 'vitest';
import { render } from '../public/js/puzzles/knight-walk/render.js';
import { generate } from '../public/js/puzzles/knight-walk/logic.js';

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

describe('騎士の散歩の画面', () => {
    it('メモがいっぱいのマスには、理由を出して足さない', () => {
        const box = node('div');
        const inputs = [];
        const puzzle = generate(1, 'easy');
        const cell = puzzle.givens.findIndex((v, c) => !v && !puzzle.holes.includes(c));
        const full = puzzle.givens.map((_, i) => (i === cell ? [22, 23, 24, 25] : []));
        render(box, puzzle, { values: puzzle.givens.slice(), notes: full }, { onInput: input => inputs.push(input) });
        click(byText(box, 'メモ'));
        const board = byClass(box, 'knight').children[0];
        board.rect = { left: 0, top: 0, width: (puzzle.width + 0.12) * 100, height: (puzzle.height + 0.12) * 100 };
        board.listeners.click({ clientX: (cell % puzzle.width + 0.56) * 100, clientY: (Math.floor(cell / puzzle.width) + 0.56) * 100 });
        expect(inputs).toEqual([]);
        expect(byClass(box, 'knight-note').textContent).toBe('メモは1マスに4つまでです');
    });
});
