import { describe, expect, it } from 'vitest';
import { createDeckStore, DECKS_KEY } from '../public/js/deck-store.js';

// 2つのタブが、同じ保存先を読み書きする
const shared = (initial) => {
    const map = new Map(initial ? [[DECKS_KEY, JSON.stringify(initial)]] : []);
    return {
        full: false,
        getItem: key => map.get(key) ?? null,
        setItem(key, value) {
            if (this.full) throw new Error('quota');
            map.set(key, value);
        },
        raw: () => JSON.parse(map.get(DECKS_KEY))
    };
};
const names = storage => createDeckStore(storage).custom().map(deck => deck.name).sort();
const ENERGY = 'basic-fire-energy';
const GRASS = 'basic-grass-energy';

describe('デッキの保存（2つのタブ）', () => {
    it('ほかのタブで作った・直したデッキを消さず、消したデッキを生き返らせない', () => {
        const storage = shared([{ id: 'x', name: 'もとから', cards: {} }]);
        const a = createDeckStore(storage), b = createDeckStore(storage);
        const made = a.create();
        a.save({ ...made, name: 'Aの' }, made);
        a.remove('x');
        const other = b.create();
        b.save({ ...other, name: 'Bの' }, other);
        expect(names(storage)).toEqual(['Aの', 'Bの']);
    });

    it('同じデッキを両方で直したら、あとを残し、先は別の名前で残す。続けて直しても増えない', () => {
        const storage = shared([{ id: 'x', name: 'デッキ', cards: {} }]);
        const a = createDeckStore(storage), b = createDeckStore(storage);
        let inA = a.find('x');
        const inB = b.find('x');
        b.save({ ...inB, cards: { [GRASS]: 1 } }, inB);
        a.reload(); // 一覧を読み直しても、編集中の中身（inA）を直す前として比べる
        inA = a.save({ ...inA, cards: { [ENERGY]: 1 } }, inA);
        inA = a.save({ ...inA, cards: { [ENERGY]: 2 } }, inA);
        const decks = createDeckStore(storage).custom();
        expect(decks.map(deck => [deck.name, deck.cards])).toEqual([['デッキ', { [ENERGY]: 2 }], ['デッキ（別）', { [GRASS]: 1 }]]);
    });

    it('ほかのタブで消したデッキを直していたら、戻す', () => {
        const storage = shared([{ id: 'x', name: 'デッキ', cards: {} }]);
        const a = createDeckStore(storage), b = createDeckStore(storage);
        const inA = a.find('x');
        b.remove('x');
        a.save({ ...inA, cards: { [ENERGY]: 1 } }, inA);
        expect(names(storage)).toEqual(['デッキ']);
    });

    it('知らないカードと読めない項目は、ほかのデッキや同じデッキの保存で消さない', () => {
        const future = { id: 'new', name: '新しい', cards: { 'future-card': 4, [ENERGY]: 1 }, memo: 'm' };
        const storage = shared([future, { id: 'broken' }, { id: 'x', name: 'x', cards: {} }]);
        const store = createDeckStore(storage);
        const x = store.find('x');
        store.save({ ...x, name: 'y' }, x);
        expect(storage.raw().slice(0, 2)).toEqual([future, { id: 'broken' }]);
        const mine = store.find('new');
        store.save({ ...mine, cards: { [ENERGY]: 2 } }, mine);
        expect(storage.raw()[0]).toEqual({ ...future, cards: { [ENERGY]: 2, 'future-card': 4 } });
    });

    it('空のまま戻る片付けは、ほかのタブで直したデッキを消さない', () => {
        const storage = shared();
        const a = createDeckStore(storage);
        const empty = a.create();
        const b = createDeckStore(storage);
        b.save({ ...b.find(empty.id), cards: { [ENERGY]: 1 } }, b.find(empty.id));
        expect(a.removeIfUnchanged(empty)).toBe(false);
        expect(names(storage)).toHaveLength(1);
        expect(a.removeIfUnchanged(a.create())).toBe(true);
    });

    it('書けないときは saved が false で、書けるようになったら、ほかのタブの分に重ねて書く', () => {
        const storage = shared();
        const a = createDeckStore(storage), b = createDeckStore(storage);
        storage.full = true;
        const deck = a.create();
        expect(a.saved()).toBe(false);
        expect(a.find(deck.id)).not.toBeNull();
        storage.full = false;
        b.create();
        a.save({ ...deck, name: 'Aの' }, deck);
        expect(a.saved()).toBe(true);
        expect(names(storage)).toEqual(['Aの', 'デッキ1']);
    });
});
