import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BoardView, { dieSvg, PLAYER_COLORS } from '../public/js/board-view.js';
import { COLUMNS, COLUMN_LENGTH, MAX_PLAYERS } from '../public/js/game.js';

// 盤の SVG が使う分だけの小さな DOM
class FakeElement {
    constructor(tag) { Object.assign(this, { tag, attrs: {}, children: [], style: {}, innerHTML: '', parent: null }); }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    appendChild(node) { node.parent = this; this.children.push(node); return node; }
    remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
    getBoundingClientRect() { return {}; }
}

let board;
beforeEach(() => {
    vi.stubGlobal('document', { createElementNS: (_, tag) => new FakeElement(tag) });
    board = new BoardView(new FakeElement('svg'));
});
afterEach(() => vi.unstubAllGlobals());

const viewOf = ({ progress = [{}, {}], runners = {}, claimed = {}, current = 0 } = {}) => ({
    current, runners,
    players: progress.map((p, id) => ({ id, progress: { ...Object.fromEntries(COLUMNS.map(c => [c, 0])), ...p } })),
    claimed: Object.fromEntries(COLUMNS.map(c => [c, claimed[c] ?? null]))
});
const count = (name, pattern) => (board.layers[name].innerHTML.match(pattern) ?? []).length;
const markers = () => [...board.layers.markers.innerHTML.matchAll(/cx="([\d.]+)" cy="([\d.]+)"/g)].map(([, x, y]) => `${x},${y}`);
const runnerAt = () => board.layers.runners.children.map(el => el.style.transform);
const TOTAL = COLUMNS.reduce((sum, c) => sum + COLUMN_LENGTH[c], 0);

describe('キャントストップの盤の描画', () => {
    it('始めは列の長さどおりのマスだけで、マーカーもランナーもない', () => {
        board.render(viewOf());
        expect(count('cells', /<rect class="cell/g)).toBe(TOTAL);
        expect(markers()).toEqual([]);
        expect(runnerAt()).toEqual([]);
    });

    it('4人が同じマスにいてもマーカーは重ならない', () => {
        board.render(viewOf({ progress: Array.from({ length: MAX_PLAYERS }, () => ({ 7: 4 })) }));
        expect(markers()).toHaveLength(MAX_PLAYERS);
        expect(new Set(markers()).size).toBe(MAX_PLAYERS);
    });

    it('取った列は持ち主の色で塗り、その列のマーカーは消す', () => {
        board.render(viewOf({ progress: [{ 2: 3, 7: 1 }, { 2: 1 }], claimed: { 2: 0 } }));
        expect(count('cells', /claimed/g)).toBe(COLUMN_LENGTH[2]);
        expect(board.layers.cells.innerHTML).toContain(`fill:${PLAYER_COLORS[0]}`);
        expect(markers()).toHaveLength(1);
    });

    it('ランナーは列ごとに使い回して上へ動き、なくなった列の分は消える', () => {
        board.render(viewOf({ runners: { 6: 2, 8: 1 } }));
        const [first] = board.layers.runners.children;
        const before = runnerAt();
        expect(count('trail', /class="trail"/g)).toBe(2);
        board.render(viewOf({ runners: { 6: 5 } }));
        expect(board.layers.runners.children).toEqual([first]);
        // 3マス上（1マス25）へ
        const y = (transform) => Number(transform.match(/([\d.]+)px\)$/)[1]);
        expect(y(before[0]) - y(runnerAt()[0])).toBe(75);
        board.render(viewOf({ current: null }));
        expect(runnerAt()).toEqual([]);
    });

    it('バーストと列を取った印は、少したつと消える', () => {
        const waits = [];
        vi.stubGlobal('setTimeout', (fn) => waits.push(fn));
        board.showBust({ 6: 2, 8: 1 });
        board.showClaim(12);
        expect(board.layers.fx.children).toHaveLength(3);
        waits.forEach(fn => fn());
        expect(board.layers.fx.children).toEqual([]);
    });

    it('ダイスの絵は目の数の点を持つ', () => {
        for (const value of [1, 2, 3, 4, 5, 6]) expect(dieSvg(value).match(/die-pip/g)).toHaveLength(value);
    });
});
