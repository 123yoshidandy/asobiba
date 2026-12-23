// 画面のなぞり方（DOM は最低限の代わりを置く）。1回のなぞりは、指を離したときの1回の入力になる（元に戻すも1回）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import numberlink from '../public/js/puzzles/numberlink/index.js';

const node = () => {
    const listeners = {};
    return {
        listeners,
        children: [],
        style: {},
        classList: { toggle() {} },
        setAttribute() {},
        getAttribute: () => null,
        append(...items) { this.children.push(...items); },
        replaceChildren(...items) { this.children = items; },
        remove() {},
        addEventListener(type, handler) { listeners[type] = handler; },
        getContext: () => null,
        // 盤面は1マス10px の 3×3
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 30, height: 30 })
    };
};

beforeEach(() => {
    vi.stubGlobal('document', { getElementById: () => null, createElement: node, createElementNS: node, head: node(), body: node() });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

const puzzle = { width: 3, height: 3, ends: [[0, 2], [3, 8]] };

function mount(paths = [[], []]) {
    const inputs = [];
    let state = { paths };
    let view = null;
    const container = node();
    view = numberlink.render(container, puzzle, state, {
        onInput(input) {
            inputs.push(input);
            state = numberlink.applyInput(puzzle, state, input);
            view.update(state);
        }
    });
    const board = container.children[0].children[0];
    const fire = (type, cell) => board.listeners[type]({ type, button: 0, pointerId: 1, clientX: (cell % 3) * 10 + 5, clientY: Math.floor(cell / 3) * 10 + 5, preventDefault() {} });
    // 盤面の座標（マスの大きさを1）で指を動かす
    const at = (type, x, y) => board.listeners[type]({ type, button: 0, pointerId: 1, clientX: x * 10, clientY: y * 10, preventDefault() {} });
    const note = () => container.children[0].children[1].textContent;
    return { inputs, fire, at, note, state: () => state };
}

describe('ナンバーリンクのなぞり', () => {
    it('数字から数マスなぞって離すと、入力は1回だけ', () => {
        const { inputs, fire, state } = mount();
        fire('pointerdown', 3);
        fire('pointermove', 4);
        fire('pointermove', 5);
        fire('pointermove', 8);
        expect(inputs).toEqual([]);
        fire('pointerup', 8);
        expect(inputs).toEqual([{ type: 'path', pair: 1, cells: [3, 4, 5, 8] }]);
        expect(state().paths[1]).toEqual([3, 4, 5, 8]);
    });

    it('角を斜めに抜けて速くなぞっても、通ったマスを順にたどる', () => {
        const { inputs, at, fire } = mount();
        fire('pointerdown', 0);
        at('pointermove', 1.7, 1.5);
        fire('pointerup', 4);
        expect(inputs).toEqual([{ type: 'path', pair: 0, cells: [0, 1, 4] }]);
    });

    it('指が数字のマスから出たのに伸びなかったときは、線を消さない', () => {
        const { inputs, fire, state } = mount([[0, 1, 2], []]);
        fire('pointerdown', 0);
        fire('pointermove', 3); // ほかの数字へは伸びない
        fire('pointerup', 3);
        expect(inputs).toEqual([]);
        expect(state().paths[0]).toEqual([0, 1, 2]);
    });

    it('反対の数字から引いて途中の線に届くと、1本につながる', () => {
        const { inputs, fire, state } = mount([[], [3, 4]]);
        fire('pointerdown', 8);
        fire('pointermove', 7);
        fire('pointermove', 4);
        fire('pointerup', 4);
        expect(inputs).toEqual([{ type: 'path', pair: 1, cells: [8, 7, 4, 3] }]);
        expect(state().paths[1]).toEqual([8, 7, 4, 3]);
    });

    it('つないだあとで戻ると、つなぐのをやめる', () => {
        const { inputs, fire } = mount([[], [3, 4]]);
        fire('pointerdown', 8);
        fire('pointermove', 7);
        fire('pointermove', 4);
        fire('pointermove', 7);
        fire('pointerup', 7);
        expect(inputs).toEqual([{ type: 'path', pair: 1, cells: [8, 7] }]);
    });

    it('すべてつないでも空きマスがあるときは、残りの数を知らせる', () => {
        const { note, fire } = mount([[0, 1, 2], []]);
        expect(note()).toBeFalsy();
        fire('pointerdown', 3);
        fire('pointermove', 4);
        fire('pointermove', 5);
        fire('pointermove', 8);
        fire('pointerup', 8);
        expect(note()).toBe('線の通らないマスがあと2つあります');
    });

    it('数字を押して離すと、その線を消す', () => {
        const { inputs, fire } = mount([[0, 1, 2], []]);
        fire('pointerdown', 0);
        fire('pointerup', 0);
        expect(inputs).toEqual([{ type: 'clear', pair: 0 }]);
    });

    it('線の途中を押して離すと、そこまでに切る（1回）', () => {
        const { inputs, fire, state } = mount([[0, 1, 2], []]);
        fire('pointerdown', 1);
        expect(inputs).toEqual([]);
        fire('pointerup', 1);
        expect(inputs).toEqual([{ type: 'path', pair: 0, cells: [0, 1] }]);
        expect(state().paths[0]).toEqual([0, 1]);
    });

    it('なぞりが打ち切られたら（pointercancel）、何も入力しない', () => {
        const { inputs, fire, state } = mount();
        fire('pointerdown', 3);
        fire('pointermove', 4);
        fire('pointercancel', 4);
        expect(inputs).toEqual([]);
        expect(state().paths).toEqual([[], []]);
    });
});
