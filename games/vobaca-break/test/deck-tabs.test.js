// 2つのタブで開いて、それぞれがデッキを直したとき
import { describe, it, expect, beforeEach } from 'vitest';
import { CARDS } from '../public/js/cards.js';
import { DECKS_KEY, MAX_DECKS, createDeckStore } from '../public/js/deck-store.js';

const [x, y, z] = CARDS.map(c => c.no);
let data;
let broken;
beforeEach(() => {
    data = new Map();
    broken = false;
    globalThis.localStorage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => {
            if (broken) throw new Error('full');
            data.set(key, String(value));
        },
        removeItem: (key) => data.delete(key)
    };
});
const raw = () => JSON.parse(data.get(DECKS_KEY));
const names = () => createDeckStore().list().map(d => d.name);

describe('別のタブのデッキを消さない', () => {
    it('それぞれが足したデッキは、両方残る', () => {
        const a = createDeckStore();
        const b = createDeckStore();
        a.add({ name: 'あ' });
        b.add({ name: 'い' });
        expect(names()).toEqual(['あ', 'い']);
        expect(new Set(raw().map(d => d.id)).size).toBe(2);
    });

    it('消したデッキは、もう片方の保存で生き返らない', () => {
        const a = createDeckStore();
        const one = a.add({ name: 'あ' });
        const two = a.add({ name: 'い' });
        const b = createDeckStore();
        a.remove(one.id);
        b.update(two.id, { name: 'う' });
        b.update(one.id, { cards: { [x]: 1 } });
        expect(names()).toEqual(['う']);
        expect(b.gone(one.id)).toBe(true);
    });

    it('同じデッキの中身を両方で直したら、あとを残し、先は別の名前で残す', () => {
        const a = createDeckStore();
        const deck = a.add({ name: 'あ', cards: { [x]: 1 } });
        const b = createDeckStore();
        a.update(deck.id, { cards: { [y]: 2 } });
        b.update(deck.id, { cards: { [z]: 3 } });
        b.update(deck.id, { cards: { [z]: 4 } });
        const list = createDeckStore().list();
        expect(list.map(d => d.cards)).toEqual([{ [z]: 4 }, { [y]: 2 }]);
        expect(list[1].name).not.toBe(list[0].name);
    });

    it('名前と中身を別々に直したら、1つにまとまる', () => {
        const a = createDeckStore();
        const deck = a.add({ name: 'あ', cards: { [x]: 1 } });
        const b = createDeckStore();
        a.update(deck.id, { cards: { [y]: 2 } });
        b.update(deck.id, { name: 'い' });
        expect(createDeckStore().list()).toMatchObject([{ name: 'い', cards: { [y]: 2 } }]);
    });

    it('上限のときは、あとの分だけを残す', () => {
        const a = createDeckStore();
        for (let i = 0; i < MAX_DECKS; i++) a.add({ cards: { [x]: 1 } });
        const b = createDeckStore();
        a.update('d1', { cards: { [y]: 2 } });
        b.update('d1', { cards: { [z]: 3 } });
        expect(raw()).toHaveLength(MAX_DECKS);
        expect(raw()[0].cards).toEqual({ [z]: 3 });
    });

    it('読み直しても、編集中のデッキはこのタブの中身のまま', () => {
        const a = createDeckStore();
        const deck = a.add({ cards: { [x]: 1 } });
        const b = createDeckStore();
        b.remove(deck.id);
        b.add({ name: 'い' });
        b.add({ name: 'う' });
        a.reload(deck.id);
        expect(a.get(deck.id)).toBeTruthy();
        a.reload();
        expect(a.list().map(d => d.name)).toEqual(['い', 'う']);
    });
});

describe('読めないデータは、元のまま残す', () => {
    const odd = [
        { id: 'd1', name: '知らない札', cards: { XX: 3, [x]: 1 }, extra: 1 },
        null,
        { id: 'bad', cards: 5 },
        ...Array.from({ length: MAX_DECKS }, (_, i) => ({ id: `d${i + 2}`, name: `${i}`, cards: { [x]: 1 } }))
    ];

    it('ほかのデッキを直しても、消しても、書き換えない', () => {
        data.set(DECKS_KEY, JSON.stringify(odd));
        const store = createDeckStore();
        store.update('d2', { cards: { [y]: 1 } });
        store.remove('d3');
        expect(raw().filter(d => d?.id !== 'd2')).toEqual(odd.filter(d => d?.id !== 'd2' && d?.id !== 'd3'));
        store.update('d1', { name: '名前だけ' });
        expect(raw()[0].cards).toEqual(odd[0].cards);
    });

    it('書けなかった変更は、次に書けたときに残る', () => {
        const a = createDeckStore();
        broken = true;
        a.add({ name: 'あ' });
        expect(a.saved()).toBe(false);
        broken = false;
        a.add({ name: 'い' });
        expect(names()).toEqual(['あ', 'い']);
    });
});
