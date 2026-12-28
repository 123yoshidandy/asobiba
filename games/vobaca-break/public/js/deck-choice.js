/**
 * 対戦で使うデッキの選び方（タイトルの設定と、オンラインの持ち込み）。DOM に依存しない
 * 設定の値は、既製のデッキの名前・'random'・'my:<id>'（自分で組んだデッキ）
 */

import { DECKS, DECK_KEYS } from './cards.js';
import { validateDeck } from './deck-rules.js';

export const myValue = (id) => `my:${id}`;
export const myIdOf = (value) => (typeof value === 'string' && value.startsWith('my:') ? value.slice(3) : null);

// 画面に並べる選択肢。違反のある自作デッキは disabled で、reason に理由
export function deckChoices(store, { random = true } = {}) {
    return [
        ...DECK_KEYS.map(value => ({ value, label: DECKS[value].short, disabled: false, reason: null })),
        ...(random ? [{ value: 'random', label: 'おまかせ', disabled: false, reason: null }] : []),
        ...store.list().map(deck => {
            const reason = validateDeck(deck.cards);
            return { value: myValue(deck.id), label: deck.name, disabled: reason !== null, reason };
        })
    ];
}

// 保存してあった設定の値が、今も選べるか
export const isDeckChoice = (value, store) => deckChoices(store).some(choice => choice.value === value && !choice.disabled);

// タイトルの設定から、対局の記録に入れる値を作る。自作デッキは中身そのものを入れる（あとで直しても「続きから」が同じになる）
// 返すのは { options } か { error }
export function deckOptions(settings, store) {
    const options = {};
    for (const [key, customKey] of [['deckA', 'customA'], ['deckB', 'customB']]) {
        const id = myIdOf(settings[key]);
        if (id === null) {
            options[key] = settings[key];
            continue;
        }
        const deck = store.get(id);
        if (!deck) return { error: '選んだデッキがありません' };
        const reason = validateDeck(deck.cards);
        if (reason) return { error: `${deck.name}：${reason}` };
        options[key] = 'custom';
        options[customKey] = { name: deck.name, cards: { ...deck.cards } };
    }
    return { options };
}

// オンラインで持ち込むデッキを送る操作。使えなければ null
export function deckCommand(value, store) {
    if (DECKS[value]) return { type: 'deck', preset: value };
    const deck = store.get(myIdOf(value));
    return deck && validateDeck(deck.cards) === null ? { type: 'deck', name: deck.name, cards: { ...deck.cards } } : null;
}
