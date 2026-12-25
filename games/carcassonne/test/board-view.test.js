import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BoardView from '../public/js/board-view.js';
import { rotatedTile } from '../public/js/tiles.js';

// 盤の SVG と指の操作が使う分だけの小さな DOM
class FakeElement {
    constructor(tag) { Object.assign(this, { tag, attrs: {}, children: [], style: {}, innerHTML: '', listeners: {}, parent: null, clientWidth: 360, clientHeight: 480 }); }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    appendChild(node) { node.parent = this; this.children.push(node); return node; }
    prepend(node) { this.appendChild(node); }
    remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
}

let container;
let taps;
let view;
beforeEach(() => {
    vi.stubGlobal('document', { createElementNS: (_, tag) => new FakeElement(tag) });
    vi.stubGlobal('ResizeObserver', class { observe() {} });
    container = new FakeElement('div');
    taps = [];
    view = new BoardView(container, { onTap: (tap) => taps.push(tap) });
});
afterEach(() => vi.unstubAllGlobals());

const pointer = (type, x, y, pointerId = 1) => container.listeners[type]({ type, pointerId, clientX: x, clientY: y, target: { closest: () => null } });
// 盤の座標（タイル1枚 = 100）の点を、画面の上で押す
const tapWorld = (wx, wy) => {
    const x = view.tx + wx * view.scale;
    const y = view.ty + wy * view.scale;
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
};
const tile = (x, y, extra = {}) => ({ x, y, type: 'D', rot: 0, meeple: null, ...extra });
const count = (name, pattern) => (view.layers[name].innerHTML.match(pattern) ?? []).length;
const state = (extra = {}) => ({ board: [tile(0, 0)], candidates: [{ x: 1, y: 0 }, { x: -1, y: 0 }], tentative: null, spots: [], selected: null, seat: 0, ...extra });

describe('カルカソンヌの盤の描画', () => {
    it('置いたタイルを1枚ずつ足し、置ける場所を枠で示す', () => {
        view.render(state());
        const [first] = view.layers.tiles.children;
        view.render(state({ board: [tile(0, 0), tile(1, 0)], candidates: [{ x: 2, y: 0 }] }));
        expect(view.layers.tiles.children).toHaveLength(2);
        expect(view.layers.tiles.children[0]).toBe(first);
        expect(view.layers.tiles.children[1].style.transformOrigin).toBe('150px 50px');
        expect(count('candidates', /class="candidate"/g)).toBe(1);
    });

    it('5人分のコマを、それぞれのタイルの上に描く', () => {
        view.render(state({ board: [0, 1, 2, 3, 4].map(seat => tile(seat, 0, { meeple: { seat, feature: 0 } })), candidates: [] }));
        expect(count('meeples', /class="meeple-on"/g)).toBe(5);
    });

    it('全部の場所が画面に入るように合わせ、押した所が正しいマスになる', () => {
        view.render(state({ board: [-3, -2, -1, 0, 1, 2].map(x => tile(x, 0)), candidates: [{ x: 3, y: 2 }, { x: -4, y: -1 }] }));
        view.fit(false);
        for (const [x, y] of [[-4, -1], [4, 3]]) {
            const sx = view.tx + x * 100 * view.scale;
            const sy = view.ty + y * 100 * view.scale;
            expect(sx >= 0 && sx <= 360 && sy >= 0 && sy <= 480).toBe(true);
        }
        tapWorld(330, 250);
        tapWorld(-10, -10);
        expect(taps.map(t => [t.x, t.y, t.spot])).toEqual([[3, 2, null], [-1, -1, null]]);
    });

    it('仮に置いたタイルの上の印を押すと、その場所が選ばれる', () => {
        const spots = rotatedTile('D', 0).features.map((_, i) => i);
        view.render(state({ tentative: { x: 1, y: 0, type: 'D', rot: 0 }, spots }));
        view.fit(false);
        expect(count('spots', /class="spot"/g)).toBe(spots.length);
        const target = view.state.spots[1];
        tapWorld(target.wx, target.wy);
        expect(taps[0].spot).toBe(target.feature);
        view.render(state({ tentative: { x: 1, y: 0, type: 'D', rot: 0 }, spots, selected: target.feature }));
        expect(count('spots', /class="spot"/g)).toBe(spots.length - 1);
        expect(count('spots', /class="meeple-new"/g)).toBe(1);
    });

    it('指を動かすと盤がずれてタップにならず、2本指で開くと大きくなる', () => {
        view.render(state());
        view.fit(false);
        const { tx } = view;
        pointer('pointerdown', 100, 100);
        pointer('pointermove', 160, 100);
        pointer('pointerup', 160, 100);
        expect(view.tx).toBe(tx + 60);
        expect(taps).toEqual([]);
        const { scale } = view;
        pointer('pointerdown', 150, 200, 1);
        pointer('pointerdown', 210, 200, 2);
        pointer('pointermove', 270, 200, 2);
        expect(view.scale).toBeGreaterThan(scale);
    });

    it('何もない盤でも落ちず、消すとタイルがなくなる', () => {
        view.render(state({ board: [], candidates: [] }));
        view.fit(false);
        view.render(state());
        view.clear();
        expect(view.layers.tiles.children).toEqual([]);
    });
});
