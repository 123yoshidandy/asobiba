/**
 * 組んだデッキの保存（この端末の中だけ）。10個まで
 * デッキは { id, name, cards: { カード番号: 枚数 } }。組みかけでも保存できる
 * 読めない保存や、なくなったカードがあっても止まらない（そのカードは外し、lost に外した種類の数を持つ）
 * 書くときは直前に読み直して、直すデッキだけを書き換える。ほかの要素は、読めないものも元のまま残す
 */

import { loadJson, saveJson } from './safe-storage.js';
import { cleanName, readCards } from './deck-rules.js';

export const DECKS_KEY = 'vobaca-break.decks';
export const MAX_DECKS = 10;
const ID = /^d\d{1,6}$/;

const loadRaw = () => {
    const saved = loadJson(DECKS_KEY, []);
    return Array.isArray(saved) ? saved : [];
};
const readable = (deck) => Boolean(deck) && typeof deck.id === 'string' && ID.test(deck.id);
const read = (deck) => {
    const { cards, lost } = readCards(deck.cards);
    return { id: deck.id, name: cleanName(deck.name), cards, lost };
};
// 一覧に出すデッキ（読める先頭の10個）
const view = (raw) => {
    const seen = new Set();
    return raw.filter(deck => readable(deck) && !seen.has(deck.id) && seen.add(deck.id)).slice(0, MAX_DECKS).map(read);
};
const sameCards = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([no, n]) => b[no] === n);
const nextId = (raw) => `d${raw.filter(readable).reduce((max, deck) => Math.max(max, Number(deck.id.slice(1))), 0) + 1}`;
const freshName = (decks, base) => {
    for (let n = 1; ; n++) {
        const suffix = n === 1 && base !== 'デッキ' ? '' : String(n);
        const name = `${Array.from(base).slice(0, 12 - suffix.length).join('')}${suffix}`;
        if (!decks.some(deck => deck.name === name)) return name;
    }
};

export function createDeckStore() {
    let unsaved = [];   // 書けなかった変更
    const latest = () => unsaved.reduce((raw, apply) => apply(raw), loadRaw());
    let decks = view(latest());
    let saved = true;   // 最後の書き込みができたか
    const write = (apply) => {
        const raw = apply(latest());
        saved = saveJson(DECKS_KEY, raw);
        unsaved = saved ? [] : [...unsaved, apply];
        decks = view(raw);
    };
    const get = (id) => decks.find(deck => deck.id === id) ?? null;

    return {
        list: () => decks,
        get,
        isFull: () => decks.length >= MAX_DECKS,
        saved: () => saved,
        // ほかのタブの保存を読み直す。keep は編集中のデッキで、このタブが見ている中身のままにする
        reload(keep = null) {
            const held = get(keep);
            decks = view(latest());
            if (held) decks = get(keep) ? decks.map(deck => (deck.id === keep ? held : deck)) : [...decks, held];
        },
        // 保存から消えている（ほかのタブで消した）
        gone: (id) => !view(latest()).some(deck => deck.id === id),
        // 新しく足す。いっぱいなら null
        add({ name = 'デッキ', cards = {} } = {}) {
            const raw = latest();
            const list = view(raw);
            if (list.length >= MAX_DECKS) {
                decks = list;
                return null;
            }
            const deck = { id: nextId(raw), name: freshName(list, cleanName(name)), cards: { ...cards } };
            write(now => [...now, deck]);
            return { ...deck, lost: 0 };
        },
        // 名前と中身を書き換える。ほかのタブで消したデッキは戻さず、このタブの表示だけ直す
        update(id, patch) {
            const base = get(id);
            if (!base) return null;
            const change = {};
            if (patch.name !== undefined) change.name = cleanName(patch.name);
            if (patch.cards !== undefined) change.cards = readCards(patch.cards).cards;
            const raw = latest();
            const theirs = view(raw).find(deck => deck.id === id);
            if (!theirs) {
                const next = { ...base, ...change, ...(change.cards ? { lost: 0 } : {}) };
                decks = decks.map(deck => (deck.id === id ? next : deck));
                return next;
            }
            // 中身を両方で直していたら、先の分は別の名前で残す（上限なら、あとの分だけ）
            const conflict = change.cards && !sameCards(theirs.cards, base.cards) && !sameCards(theirs.cards, change.cards);
            const copyId = conflict && view(raw).length < MAX_DECKS ? nextId(raw) : null;
            write(now => {
                const at = now.findIndex(deck => readable(deck) && deck.id === id);
                if (at < 0) return now;
                const next = now.map((deck, i) => (i === at ? { ...deck, ...change } : deck));
                if (!copyId || view(now).length >= MAX_DECKS || now.some(deck => deck?.id === copyId)) return next;
                return [...next, { ...now[at], id: copyId, name: freshName(view(now), cleanName(now[at].name)) }];
            });
            return get(id);
        },
        remove(id) {
            write(now => {
                const at = now.findIndex(deck => readable(deck) && deck.id === id);
                return at < 0 ? now : now.filter((_, i) => i !== at);
            });
        }
    };
}
