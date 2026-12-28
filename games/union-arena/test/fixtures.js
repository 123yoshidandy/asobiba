// テストだけで使う仮の札。public/ には入れない
import { createGame, applyAction } from '../public/js/game.js';

const character = (name, extra) => ({ type: 'character', name, work: 'test', color: 'green', need: 0, ap: 1, energy: 1, bp: 2000, traits: [], keywords: {}, ...extra });

export const CARDS = {
    plain: character('テスト用の兵'),
    strong: character('テスト用の将', { bp: 4000, keywords: { impact: 1 } }),
    weak: character('テスト用の新兵', { bp: 1000 }),
    costly: character('テスト用の巨人', { need: 2, bp: 5000 }),
    raider: character('テスト用の兵・改', { bp: 3000, raid: { name: 'テスト用の兵' } }),
    scout: character('テスト用の斥候', { keywords: { step: true }, onPlay: [{ op: 'draw', n: 1 }], onLeave: [{ op: 'draw', n: 1 }] }),
    act: character('テスト用の応援', { trigger: 'active' }),
    last: character('テスト用の番人', { trigger: 'final' }),
    base: { type: 'field', name: 'テスト用の砦', work: 'test', color: 'green', need: 0, ap: 1, energy: 2 },
    order: { type: 'event', name: 'テスト用の号令', work: 'test', color: 'green', need: 0, ap: 1, effect: [{ op: 'retire', maxBp: 2000 }] }
};

const FILL = ['plain', 'strong', 'weak', 'costly', 'raider', 'scout', 'act', 'base', 'order'];
export const DECK = [...FILL.flatMap((id) => Array(4).fill(id)), ...Array(4).fill('last')];
// 50枚にする残り10枚は、番号を分けて4枚までにする
for (let i = 0; i < 10; i++) {
    CARDS[`extra${i}`] = character(`テスト用の隊員${i}`, { trigger: ['get', 'draw', 'special'][i] });
    DECK.push(`extra${i}`);
}

export const newGame = (seed = 1) => createGame({ seed, cards: CARDS, decks: [DECK, DECK] });

export const answer = (state, data) => applyAction(state, state.pending.player, { type: 'answer', choice: state.pending.id, ...data });

// 引き直しを済ませた状態
export const started = (seed) => answer(answer(newGame(seed), {}), {});

// 場に直接カードを置く（局面を作る）
export function put(state, seat, zone, id, extra) {
    const card = { uid: state.nextUid++, id, rested: false, boost: 0, used: false, attacked: 0, blocked: 0, under: [], ...extra };
    state.players[seat][zone].push(card);
    return card.uid;
}

// テスト用の2つ目の並び（軽いキャラを厚くした形）
export const DECK_LIGHT = DECK.map((id) => (id === 'costly' ? 'light' : id));
CARDS.light = character('テスト用の身軽な兵', { bp: 2500, keywords: { step: true } });

export const DATA = {
    cards: CARDS,
    decks: [{ id: 'test-a', name: 'テスト用A', cards: DECK }, { id: 'test-b', name: 'テスト用B', cards: DECK_LIGHT }]
};
