// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 子とクラスと押したときの処理だけを持つ、小さな部品
const fake = () => {
    const classes = new Set();
    const node = {
        children: [], textContent: '',
        set className(value) { value.split(' ').forEach(c => classes.add(c)); },
        classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: c => classes.has(c) },
        append: (...list) => node.children.push(...list),
        replaceChildren: (...list) => { node.children = list; },
        addEventListener: (type, fn) => { node.click = fn; }
    };
    return node;
};
const buttons = node => (node.click ? [node] : node.children.flatMap(buttons));

describe('結果の枠', () => {
    let result;
    let ui;
    const view = {
        me: null, // 全員が CPU（観戦）
        players: [{ id: 0, name: 'CPU1' }, { id: 1, name: 'CPU2' }, { id: 2, name: 'CPU3' }],
        result: { winnerIds: [0, 1], reason: 'pool' }
    };
    beforeEach(() => {
        result = fake();
        vi.stubGlobal('document', { getElementById: () => result, createElement: fake });
        ui = Object.assign(Object.create(UI.prototype), { resultFolded: false, controller: null });
    });
    afterEach(() => vi.unstubAllGlobals());

    const labels = () => buttons(result).map(b => b.textContent);
    const press = text => buttons(result).find(b => b.textContent === text).click();

    it('人の席がない一部同点でも、中身とボタンが出る', () => {
        ui.renderResult(view);
        expect(result.children[0].textContent).toBe('🏆 CPU1・CPU2の勝ち！');
        expect(labels()).toEqual(['もう一度', 'ホームへ', '庭を見る']);
    });

    it('「庭を見る」で畳み、「結果」で戻す。次の対局には残らない', () => {
        ui.renderResult(view);
        press('庭を見る');
        expect(result.classList.contains('folded')).toBe(true);
        expect(labels()).toEqual(['もう一度', '結果']);
        press('結果');
        expect(result.classList.contains('folded')).toBe(false);
        press('庭を見る');
        ui.renderResult({ ...view, result: null });
        expect(result.classList.contains('folded')).toBe(false);
        expect(ui.resultFolded).toBe(false);
    });
});
