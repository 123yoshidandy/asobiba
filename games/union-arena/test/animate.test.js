import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// 画面がないので、動きの部品は、複製を body に足すだけの代わりにする
const flights = [];
vi.mock('../public/js/motion/motion.js', () => ({
    enabled: () => true,
    rectOf: (el) => el?.rect ?? null,
    track: () => {},
    flipFrom: (before, table) => table.moved?.() ?? [],
    fly: (from, to, { content }) => new Promise((resolve) => {
        const flyer = { content, to, removed: false, remove() { this.removed = true; }, land: resolve };
        globalThis.document.body.lastElementChild = flyer;
        flights.push(flyer);
    })
}));

const { animate, snapshot, rehide, reset } = await import('../public/js/animate.js');

const rect = { left: 0, top: 0, width: 40, height: 60 };
const cardEl = (uid) => ({
    dataset: { uid }, rect, style: {}, parentElement: { className: 'line front' },
    get outerHTML() { return `<button class="card" data-uid="${uid}"${this.style.visibility ? ' style="visibility: hidden;"' : ''}></button>`; }
});
const tableOf = (cards) => ({
    querySelectorAll: () => Object.values(cards),
    querySelector: (selector) => {
        const uid = /data-uid="(\d+)"/.exec(selector)?.[1];
        return uid && !selector.includes('.head') ? cards[uid] ?? null : { rect };
    }
});

describe('札を飛ばしている途中の更新', () => {
    beforeEach(() => {
        flights.length = 0;
        vi.stubGlobal('document', { hidden: false, body: { lastElementChild: null }, querySelectorAll: () => [] });
    });
    afterEach(() => {
        reset();
        vi.unstubAllGlobals();
    });

    const enter = { kind: 'enter', uid: 5, seat: 0 };

    it('隠している札を控えても、複製には非表示を持ち込まない', () => {
        const card = cardEl('5');
        const table = tableOf({ 5: card });
        animate(table, new Map(), [enter], 0);
        rehide(table);
        expect(card.style.visibility).toBe('hidden');
        expect(snapshot(table).get('5').html).not.toContain('hidden');
    });

    it('同じ札の次の動きが来たら、前の複製を消し、あとから終わっても本物を出さない', async () => {
        const card = cardEl('5');
        const table = tableOf({ 5: card });
        animate(table, new Map(), [enter], 0);
        animate(table, snapshot(table), [enter], 0);
        expect(flights.map((flyer) => flyer.removed)).toEqual([true, false]);
        flights[0].land();
        await Promise.resolve();
        expect(card.style.visibility).toBe('hidden');
        flights[1].land();
        await Promise.resolve();
        expect(card.style.visibility).toBe('');
    });

    // 本物の要素にかける動きの代わり
    const animated = (uid) => {
        const el = cardEl(uid);
        el.animations = [];
        el.querySelector = () => null;
        el.animate = (frames, timing) => {
            const animation = {
                currentTime: 0, cancelled: false, cancel() { this.cancelled = true; },
                effect: { target: el, getKeyframes: () => frames, getTiming: () => timing, getComputedTiming: () => ({ endTime: timing.duration }) }
            };
            el.animations.push(animation);
            return animation;
        };
        return el;
    };

    it('途中で描き直すと、残りを新しい要素が引き継ぎ、次の動きが来たら止める', () => {
        const cards = { 5: animated('5') };
        const table = tableOf(cards);
        animate(table, new Map(), [{ kind: 'rest', uid: 5, seat: 0 }], 0);
        cards[5].animations[0].currentTime = 100;
        cards[5] = animated('5');
        rehide(table);
        rehide(table);
        expect(cards[5].animations.map((each) => each.currentTime)).toEqual([100]);
        animate(table, snapshot(table), [{ kind: 'ap', seat: 0 }], 0);
        expect(cards[5].animations[0].cancelled).toBe(true);
    });

    it('終わった動きは引き継がない', () => {
        const cards = { 5: animated('5') };
        const table = tableOf(cards);
        table.moved = () => [cards[5].animate([], { duration: 320 })];
        animate(table, new Map(), [{ kind: 'shift', uid: 5, seat: 0 }], 0);
        cards[5].animations[0].currentTime = 320;
        cards[5] = animated('5');
        rehide(table);
        expect(cards[5].animations).toEqual([]);
    });

    it('手札の見えていない所へ引いた札は、手札の欄の端へ飛ばす', () => {
        const card = cardEl('5');
        card.rect = { left: 500, top: 10, width: 40, height: 60 };
        const hand = { rect: { left: 0, top: 0, width: 390, height: 100 } };
        const table = tableOf({ 5: card });
        const found = table.querySelector;
        table.querySelector = (selector) => (selector === '.hand' ? hand : found(selector));
        animate(table, new Map(), [{ kind: 'draw', uid: 5, seat: 0 }], 0);
        expect(flights[0].to.left).toBe(350);
    });

    it('飛んでいる途中で場を離れた札は、前の複製を消してから送る', () => {
        const cards = { 5: cardEl('5') };
        const table = tableOf(cards);
        animate(table, new Map(), [enter], 0);
        const before = snapshot(table);
        delete cards[5];
        animate(table, before, [{ kind: 'leave', uid: 5, seat: 0 }], 0);
        expect(flights.map((flyer) => flyer.removed)).toEqual([true, false]);
        expect(flights[1].content).not.toContain('hidden');
    });
});
