import { describe, expect, it } from 'vitest';
import { examplesHtml, renderExamples, EXAMPLE_SIZE } from '../client/js/help-pictures.js';

// 2つのマスに、ちがう数字を入れる小さな種類（check は同じ数字のマスをまちがいにする）
const type = {
    rules: ['1つ目の段落', '2つ目の段落'],
    examples: [
        { puzzle: { n: 2 }, state: { values: [1, 2] }, caption: 'ちがう数字', verdict: 'ok', rule: 0 },
        { puzzle: { n: 2 }, state: { values: [1, 1] }, caption: '同じ <数字>', verdict: 'ng', highlight: [0], size: [90, 60] },
        { puzzle: { n: 2 }, state: { values: [0, 0] }, caption: '説明だけ', rule: 9 }
    ],
    check: (puzzle, state) => {
        const same = state.values[0] && state.values[0] === state.values[1];
        return { solved: !same && state.values.every(Boolean), errors: same ? [0, 1] : [] };
    },
    render(container, puzzle, state, options) {
        const calls = { container, puzzle, state, options, updates: [] };
        container.rendered = calls;
        return { update: (next, decoration) => calls.updates.push({ next, decoration }), destroy() {} };
    }
};

// renderExamples が使う所だけの、偽の DOM（[data-pic] の要素と、その中の .pic-board）
function fakeRoot(html) {
    const nodes = [...html.matchAll(/data-pic="(\d+)"/g)].map(([, index]) => {
        const board = { style: {} };
        return { dataset: { pic: index }, board, querySelector: (selector) => (selector === '.pic-board' ? board : null) };
    });
    return { nodes, querySelectorAll: (selector) => (selector === '[data-pic]' ? nodes : []) };
}

describe('遊び方の図', () => {
    it('例は rule の段落のあとに置き、rule がない・範囲の外なら最後の段落のあと', () => {
        expect(examplesHtml(type, 0)).toContain('data-pic="0"');
        expect(examplesHtml(type, 0)).not.toContain('data-pic="1"');
        const last = examplesHtml(type, 1);
        expect(last).toContain('data-pic="1"');
        expect(last).toContain('data-pic="2"');
        expect(examplesHtml({ rules: ['a'] }, 0)).toBe('');
    });

    it('説明の行は文字で ○・✕ を付けてエスケープし、見出し（h3）を作らない', () => {
        const html = examplesHtml(type, 0) + examplesHtml(type, 1);
        expect(html).toContain('○ よい');
        expect(html).toContain('✕ だめ');
        expect(html).toContain('同じ &lt;数字&gt;');
        expect(html).not.toMatch(/<h3/);
        expect(html).toContain('aria-hidden="true"');
        expect(html.match(/pic-mark/g)).toHaveLength(2);
    });

    it('盤面は種類の render で読むだけに描き、まちがいと完成は check から、光らせるマスは例から付ける', () => {
        const root = fakeRoot(examplesHtml(type, 0) + examplesHtml(type, 1));
        renderExamples(root, type);
        const [ok, ng, plain] = root.nodes.map(node => node.board);
        expect(ok.rendered.options).toEqual({ readOnly: true });
        expect(ok.rendered.updates).toEqual([{ next: type.examples[0].state, decoration: { errors: [], solved: true, highlight: [] } }]);
        expect(ng.rendered.updates[0].decoration).toEqual({ errors: [0, 1], solved: false, highlight: [0] });
        expect(ng.style).toEqual({ width: '90px', height: '60px' });
        expect(plain.style).toEqual({ width: `${EXAMPLE_SIZE[0]}px`, height: `${EXAMPLE_SIZE[1]}px` });
    });

    it('例のない番号の入れ物は飛ばす', () => {
        const root = fakeRoot('<div data-pic="7"></div>');
        expect(() => renderExamples(root, type)).not.toThrow();
        expect(root.nodes[0].board.rendered).toBeUndefined();
    });
});
