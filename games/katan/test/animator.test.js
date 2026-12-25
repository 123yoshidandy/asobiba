import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { playAnimations } from '../public/js/animator.js';
import { GEOMETRY } from '../public/js/board.js';
import { HEX_SIZE } from '../public/js/board-view.js';

// 演出が使う分だけの小さな DOM。動かした要素は animations に残す
let animations;
let elements;

class FakeElement {
    constructor(tag = 'div', rect = { left: 0, top: 0, width: 40, height: 40 }) {
        Object.assign(this, { tag, rect, children: [], className: '', textContent: '', style: {}, attrs: {}, parent: null, isConnected: true });
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    append(...nodes) { nodes.forEach(node => { node.parent = this; this.children.push(node); }); }
    remove() {
        if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this);
        this.parent = null;
    }
    getBoundingClientRect() {
        const { left, top, width, height } = this.rect;
        return { left, top, width, height, right: left + width, bottom: top + height };
    }
    getScreenCTM() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
    animate(frames, timing) {
        animations.push({ node: this, frames, timing });
        return { finished: new Promise(() => {}), currentTime: 0 };
    }
    // セレクタごとに同じ要素を返す（席の欄・盤の駒など）
    querySelector(selector) {
        const key = `${this.tag} ${selector}`;
        const seat = selector.match(/data-seat="(\d)"/)?.[1];
        elements[key] ??= new FakeElement(selector, seat === undefined ? { ...this.rect } : { left: Number(seat) * 100, top: 700, width: 40, height: 40 });
        return elements[key];
    }
    querySelectorAll(selector) { return [this.querySelector(selector)]; }
}

let refs;
const seats = [0, 1, 2, 3];
const viewOf = (events, eventId = events.length) => ({ board: {}, me: { id: 0 }, players: seats.map(id => ({ id })), eventId, events });
const play = (...events) => playAnimations(viewOf([], 0), viewOf(events.map((e, i) => ({ id: i + 1, ...e }))), refs);
const cards = () => refs.fx.children.filter(node => node.className.startsWith('fx-card'));
const dice = () => refs.fx.children.filter(node => node.className.includes('fx-die'));
const pointOf = (transform) => transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/).slice(1).map(Number);

beforeEach(() => {
    vi.useFakeTimers();
    animations = [];
    elements = {};
    vi.stubGlobal('window', {});
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    vi.stubGlobal('document', { hidden: false, createElement: (tag) => new FakeElement(tag), createElementNS: (_, tag) => new FakeElement(tag) });
    refs = {
        board: new FakeElement('board', { left: -300, top: -300, width: 600, height: 600 }),
        fx: new FakeElement('fx'), players: new FakeElement('players'), hand: new FakeElement('hand'), dice: new FakeElement('dice')
    };
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('演出を出さないとき', () => {
    const event = { id: 1, type: 'gain', player: 1, cards: { wood: 2 } };

    it('最初のビュー・番号の戻ったビュー・新しい出来事のないビューでは何も出さない', () => {
        playAnimations(null, viewOf([event]), refs);
        playAnimations(viewOf([], 5), viewOf([event], 1), refs);
        playAnimations(viewOf([event], 1), viewOf([event], 1), refs);
        expect(refs.fx.children).toEqual([]);
    });

    it('画面が隠れているとき・動きを減らす設定のときは何も出さない', () => {
        document.hidden = true;
        play(event);
        document.hidden = false;
        vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }));
        play(event);
        expect(refs.fx.children).toEqual([]);
    });
});

describe('飛ぶカードとサイコロ', () => {
    it('生産の資源は、出た目のタイルからもらった人の席へ、枚数分（上限5枚）飛ぶ', () => {
        play({ type: 'produce', gains: [{ hex: 3, player: 1, resource: 'wood', count: 2 }, { hex: 5, player: 2, resource: 'ore', count: 9 }] });
        expect(cards().map(node => node.className)).toEqual([...Array(2).fill('fx-card res-wood'), ...Array(5).fill('fx-card res-ore')]);
        const { frames } = animations[0];
        const hex = GEOMETRY.hexes[3];
        expect(pointOf(frames[0].transform)).toEqual([Number((hex.x * HEX_SIZE).toFixed(1)), Number((hex.y * HEX_SIZE).toFixed(1))]);
        expect(pointOf(frames.at(-1).transform)).toEqual([120, 720]);
    });

    it('4人が同時に振ると、席の色のサイコロが2個ずつ、目の数の点を持って出る', () => {
        play(...seats.map(player => ({ type: 'roll', player, dice: [player + 1, 6] })));
        expect(dice()).toHaveLength(8);
        for (const player of seats) {
            const own = dice().filter(node => node.className.includes(`owner-${player}`));
            expect(own.map(node => node.children.length)).toEqual([player + 1, 6]);
        }
        // 止まる場所は重ならない
        const rests = animations.filter(a => a.node.className.includes('fx-die')).map(a => a.frames.at(-1).transform.match(/^translate\([^)]*\)/)[0]);
        expect(new Set(rests).size).toBe(8);
    });

    it('建てるときは払った資源が飛び、その場所の建物を落とす', () => {
        play({ type: 'build', player: 1, piece: 'road', at: 4, cost: { wood: 1, brick: 1 } });
        expect(cards()).toHaveLength(2);
        expect(animations.some(a => a.node === elements['board .road[data-edge="4"]'])).toBe(true);
    });

    it('すべての種類の出来事を落ちずに見せ、時間がたつと飛んだものは消える', () => {
        play(
            { type: 'roll', player: 0, dice: [1, 2] },
            { type: 'produce', gains: [] },
            { type: 'build', player: 0, piece: 'city', at: 2 },
            { type: 'discard', player: 1, count: 4 },
            { type: 'robber', from: 0, to: 7 },
            { type: 'steal', from: 1, to: 0 },
            { type: 'buyDev', player: 0, cost: { sheep: 1, wheat: 1, ore: 1 } },
            { type: 'playDev', player: 2, card: 'knight' },
            { type: 'monopoly', player: 3, resource: 'wheat', taken: [{ player: 0, count: 2 }] },
            { type: 'bankTrade', player: 0, give: 'wood', count: 4, get: 'ore' },
            { type: 'trade', from: 0, to: 1, give: { wood: 1 }, get: { ore: 2 } },
            { type: 'award', award: 'longestRoad', from: null, to: 2 }
        );
        expect(animations.some(a => a.node === elements['board .robber'])).toBe(true);
        expect(refs.fx.children.some(node => node.textContent === '交易路')).toBe(true);
        expect(refs.fx.children.length).toBeGreaterThan(10);
        vi.advanceTimersByTime(60000);
        expect(refs.fx.children).toEqual([]);
    });

    it('たまった出来事は新しいほうから12件だけ見せる', () => {
        play(...Array.from({ length: 20 }, () => ({ type: 'gain', player: 1, cards: { sheep: 1 } })));
        expect(cards()).toHaveLength(12);
    });
});
