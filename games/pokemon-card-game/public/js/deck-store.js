/**
 * 作ったデッキの保存（localStorage）
 * 構築済みデッキ（decks.js）と同じ { id, name, cards } の形で、いくつでも保存できる
 * エクストラのデッキだけ、format: 'extra' を持つ（持たないデッキは standard。前の版で保存したデッキはそのまま使える）
 */

import { DECKS } from './decks.js';
import { CARDS, resolveCardId } from './card-data.js';
import { normalizeFormat } from './regulation.js';

export const DECKS_KEY = 'pokemon-card-game:decks';
export const MAX_NAME_LENGTH = 16;

const browserStorage = () => (typeof localStorage === 'undefined' ? null : localStorage);

// 作ったデッキの一覧を書く道は、write の1か所。書く直前に保存先を読み直し、このタブがした変更だけを当てる（ほかのタブの分を消さない）。
// 保存先の項目は、触るデッキのほかは元のまま書き戻す（このタブの知らないカードや、読めない項目を落とさない）
export function createDeckStore(storage = browserStorage()) {
    let unsaved = []; // 書けなかった変更。次に書くときに当て直す
    let saved = true;
    let decks = view(readRaw());

    function loadRaw() {
        try {
            const list = JSON.parse(storage?.getItem(DECKS_KEY) ?? '[]');
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    }

    function readRaw() {
        return unsaved.reduce((list, apply) => apply(list), loadRaw());
    }

    function write(apply) {
        const list = apply(readRaw());
        try {
            if (!storage) throw new Error('保存先がない');
            storage.setItem(DECKS_KEY, JSON.stringify(list));
            saved = true;
            unsaved = [];
        } catch {
            // 保存できない環境でも、この画面を開いている間は使える
            saved = false;
            unsaved.push(apply);
        }
        decks = view(list);
    }

    const find = id => DECKS.find(deck => deck.id === id) ?? decks.find(deck => deck.id === id) ?? null;

    return {
        // 作ったデッキ（新しい順）
        custom: () => decks,
        // 共有デッキ（DECKS。shared-decks.js がサーバーの内容で並べ直す）と、作ったデッキ
        all: () => [...DECKS.map(deck => ({ ...deck, shared: true })), ...decks],
        find,
        // 最後の書き込みができたか
        saved: () => saved,
        // ほかのタブが書いたとき
        reload() {
            decks = view(readRaw());
        },

        // 新しく作る（base を渡すと、その中身をコピーする）
        create(base = null) {
            decks = view(readRaw());
            const deck = {
                id: newId(),
                name: base ? copyName(base.name) : nextName(),
                cards: base ? { ...base.cards } : {},
                ...(base?.format === 'extra' ? { format: 'extra' } : {})
            };
            write(list => [deck, ...list]);
            return deck;
        },

        // before は、直す前にこのタブが持っていた中身。ほかのタブが先に直していたら、その分は「（別）」の名前で残す。
        // ほかのタブで消されていたら、直しているこちらの中身を戻す
        save(deck, before = null) {
            const next = clean(deck);
            const copyId = newId();
            write(list => {
                const entry = list.find(raw => isDeckLike(raw) && raw.id === next.id);
                if (!entry) return before ? [next, ...list] : list;
                const result = list.map(raw => (raw === entry ? merge(entry, next) : raw));
                const stored = clean(entry);
                if (before && !sameDeck(stored, clean(before)) && !sameDeck(stored, next) && !list.some(raw => raw?.id === copyId)) {
                    result.splice(list.indexOf(entry) + 1, 0, { ...entry, id: copyId, name: otherName(stored.name, view(list)) });
                }
                return result;
            });
            return decks.find(saved => saved.id === next.id) ?? next;
        },

        remove(id) {
            write(list => list.filter(raw => raw?.id !== id));
        },

        // 空のまま・コピーのまま戻ったときの片付け。ほかのタブが直していたら、知らないカードが入っていたら、消さない
        removeIfUnchanged(before) {
            const untouched = raw => isDeckLike(raw) && raw.id === before.id && sameDeck(clean(raw), clean(before)) && Object.keys(unknownCards(raw)).length === 0;
            if (!readRaw().some(untouched)) return false;
            write(list => list.filter(raw => !untouched(raw)));
            return true;
        }
    };

    function nextName() {
        for (let n = 1; ; n++) {
            const name = `デッキ${n}`;
            if (!decks.some(deck => deck.name === name)) return name;
        }
    }

    // 「〇〇のコピー」。もうあれば「〇〇のコピー2」…（長すぎるときは、元の名前のほうを詰める）
    function copyName(baseName) {
        for (let n = 1; ; n++) {
            const suffix = `のコピー${n === 1 ? '' : n}`;
            const name = baseName.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
            if (!decks.some(deck => deck.name === name)) return name;
        }
    }
}

const newId = () => `custom-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

const view = list => list.filter(isDeckLike).map(clean);

function otherName(baseName, decks) {
    for (let n = 1; ; n++) {
        const suffix = `（別${n === 1 ? '' : n}）`;
        const name = baseName.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
        if (!decks.some(deck => deck.name === name)) return name;
    }
}

function sameDeck(a, b) {
    const ids = Object.keys(a.cards);
    return a.name === b.name && (a.format ?? '') === (b.format ?? '')
        && ids.length === Object.keys(b.cards).length && ids.every(id => a.cards[id] === b.cards[id]);
}

// このタブの版が知らないカード（新しい版で足したカードなど）
function unknownCards(raw) {
    return Object.fromEntries(Object.entries(raw.cards).filter(([id, count]) => !Object.hasOwn(CARDS, resolveCardId(id)) && Number.isInteger(count) && count > 0));
}

// 直した中身を、元の項目に重ねる（知らないカードと項目は残す）
function merge(entry, next) {
    const merged = { ...entry, ...next, cards: { ...next.cards, ...unknownCards(entry) } };
    if (!next.format && normalizeFormat(entry.format) === 'extra') delete merged.format;
    return merged;
}

function isDeckLike(deck) {
    return deck && typeof deck.id === 'string' && typeof deck.name === 'string' && deck.cards && typeof deck.cards === 'object';
}

// 前の版のカードIDは今のIDに読み替える。知らないカード（カードを外したときなど）や、おかしな枚数は捨てる
function clean(deck) {
    const cards = {};
    Object.entries(deck.cards).forEach(([savedId, count]) => {
        const id = resolveCardId(savedId);
        if (!Object.hasOwn(CARDS, id) || !Number.isInteger(count) || count <= 0) return;
        cards[id] = (cards[id] ?? 0) + count;
    });
    const name = String(deck.name).trim().slice(0, MAX_NAME_LENGTH) || 'デッキ';
    return { id: deck.id, name, cards, ...(normalizeFormat(deck.format) === 'extra' ? { format: 'extra' } : {}) };
}
