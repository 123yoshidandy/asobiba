/**
 * 組んだデッキの保存（この端末の中だけ）。10個まで
 * デッキは { id, name, cards: { カード番号: 枚数 } }。組みかけでも保存できる
 * 読めない保存や、なくなったカードがあっても止まらない（そのカードは外し、lost に外した種類の数を持つ）
 */

import { loadJson, saveJson } from './safe-storage.js';
import { cleanName, readCards } from './deck-rules.js';

export const DECKS_KEY = 'vobaca-break.decks';
export const MAX_DECKS = 10;
const ID = /^d\d{1,6}$/;

export function createDeckStore() {
    const load = () => {
        const saved = loadJson(DECKS_KEY, []);
        const seen = new Set();
        return (Array.isArray(saved) ? saved : [])
            .filter(deck => deck && typeof deck.id === 'string' && ID.test(deck.id) && !seen.has(deck.id) && seen.add(deck.id))
            .slice(0, MAX_DECKS)
            .map(deck => {
                const { cards, lost } = readCards(deck.cards);
                return { id: deck.id, name: cleanName(deck.name), cards, lost };
            });
    };
    let decks = load();
    let saved = true;   // 最後の書き込みができたか
    const persist = () => { saved = saveJson(DECKS_KEY, decks.map(({ id, name, cards }) => ({ id, name, cards }))); };

    const nextId = () => `d${decks.reduce((max, deck) => Math.max(max, Number(deck.id.slice(1))), 0) + 1}`;
    const freshName = (base) => {
        for (let n = 1; ; n++) {
            const suffix = n === 1 && base !== 'デッキ' ? '' : String(n);
            const name = `${Array.from(base).slice(0, 12 - suffix.length).join('')}${suffix}`;
            if (!decks.some(deck => deck.name === name)) return name;
        }
    };

    return {
        list: () => decks,
        get: (id) => decks.find(deck => deck.id === id) ?? null,
        isFull: () => decks.length >= MAX_DECKS,
        saved: () => saved,
        // 新しく足す。いっぱいなら null
        add({ name = 'デッキ', cards = {} } = {}) {
            if (decks.length >= MAX_DECKS) return null;
            const deck = { id: nextId(), name: freshName(cleanName(name)), cards: { ...cards }, lost: 0 };
            decks = [...decks, deck];
            persist();
            return deck;
        },
        // 名前と中身を書き換える
        update(id, patch) {
            const at = decks.findIndex(deck => deck.id === id);
            if (at < 0) return null;
            const next = { ...decks[at] };
            if (patch.name !== undefined) next.name = cleanName(patch.name);
            if (patch.cards !== undefined) Object.assign(next, { cards: readCards(patch.cards).cards, lost: 0 });
            decks = decks.map((deck, i) => (i === at ? next : deck));
            persist();
            return next;
        },
        remove(id) {
            decks = decks.filter(deck => deck.id !== id);
            persist();
        }
    };
}
