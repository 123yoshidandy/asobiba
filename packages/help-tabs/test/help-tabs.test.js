import { afterEach, describe, expect, it } from 'vitest';
import { groupItems, host } from '../src/help-tabs.js';

const h = label => ({ start: true, label });
const p = { start: false };

describe('組み分け', () => {
    it('見出しごとに1つのタブにし、続く要素はその見出しのタブに入れる', () => {
        expect(groupItems([h('目的'), p, h('手番'), p, p])).toEqual({
            intro: [],
            groups: [{ label: '目的', items: [0, 1] }, { label: '手番', items: [2, 3, 4] }]
        });
    });

    it('最初の見出しより前は、前置きにする', () => {
        expect(groupItems([p, p, h('目的'), p]).intro).toEqual([0, 1]);
    });

    it('同じ名前（data-tab）が続けば、1つのタブにまとめる', () => {
        const { groups } = groupItems([h('陣営'), p, h('陣営'), p, h('操作')]);
        expect(groups).toEqual([{ label: '陣営', items: [0, 1, 2, 3] }, { label: '操作', items: [4] }]);
    });

    it('見出しがなければ、タブを作らない', () => {
        expect(groupItems([p, p])).toEqual({ intro: [0, 1], groups: [] });
    });
});

describe('共有の入れ物（host）', () => {
    // 入れ物の中身を差し替える偽物。MutationObserver は差し替えのたびに呼ぶ
    function setup() {
        let content = [];
        const observers = [];
        globalThis.MutationObserver = class {
            constructor(callback) { this.callback = callback; observers.push(this); }
            observe() {}
            disconnect() { observers.splice(observers.indexOf(this), 1); }
        };
        const container = { querySelectorAll: selector => (selector === '[data-help-tabs]' ? content.filter(el => el.marked) : []) };
        const replace = next => { content = next; observers.forEach(o => o.callback([])); };
        return { container, replace, observers };
    }

    afterEach(() => { delete globalThis.MutationObserver; });

    it('印のある中身（遊び方）だけをタブにし、ほかのシートは触らない', () => {
        const { container, replace } = setup();
        const applied = [];
        host(container, el => applied.push(el.name));
        expect(applied).toEqual([]);
        replace([{ name: '捨て札' }, { name: '選択肢' }]);
        expect(applied).toEqual([]);
        replace([{ name: '遊び方', marked: true }]);
        expect(applied).toEqual(['遊び方']);
        replace([{ name: '記録' }]);
        expect(applied).toEqual(['遊び方']);
    });

    it('選んだタブは、作り直される遊び方の要素でなく、残る入れ物に覚える', () => {
        const { container, replace } = setup();
        const stores = [];
        host(container, (el, store) => stores.push(store));
        replace([{ name: '遊び方', marked: true }]);
        replace([{ name: '遊び方', marked: true }]);
        expect(stores).toEqual([container, container]);
    });

    it('読み込んだときに印のある中身があれば、すぐタブにする。止めたら見ない', () => {
        const { container, replace, observers } = setup();
        const applied = [];
        replace([{ name: '遊び方', marked: true }]);
        const stop = host(container, el => applied.push(el.name));
        expect(applied).toEqual(['遊び方']);
        stop();
        expect(observers).toEqual([]);
        replace([{ name: '遊び方2', marked: true }]);
        expect(applied).toEqual(['遊び方']);
    });
});

describe('画面のないところ', () => {
    it('node で読み込んでも動かない', async () => {
        await expect(import('../src/help-tabs.js')).resolves.toHaveProperty('tabify');
    });
});
