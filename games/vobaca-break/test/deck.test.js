import { describe, it, expect, beforeEach } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS, DECK_KEYS, deckCards } from '../public/js/cards.js';
import { deckProblems, expandDeck, fillDeck, presetCards, readCards, totalOf, validateDeck } from '../public/js/deck-rules.js';
import { DECKS_KEY, MAX_DECKS, createDeckStore } from '../public/js/deck-store.js';
import { deckChoices, deckCommand, deckOptions, myValue } from '../public/js/deck-choice.js';
import { listCards } from '../public/js/deck-editor.js';
import { createRandom } from '../public/js/random.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const events = CARDS.filter(c => c.event);
const charas = CARDS.filter(c => !c.event);
// 学校を混ぜた、でたらめな40枚（イベントは8枚まで）
const mixedDeck = (seed) => {
    const random = createRandom(seed);
    const cards = {};
    for (let n = 0, ev = 0; n < 40;) {
        const card = CARDS[Math.floor(random() * CARDS.length)];
        if (card.event && ev >= 8) continue;
        cards[card.no] = (cards[card.no] ?? 0) + 1;
        n++;
        if (card.event) ev++;
    }
    return cards;
};
const playOut = (game, level = 'normal') => {
    for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES[level]), game.lastError).toBe(true);
    expect(game.isOver()).toBe(true);
};
const replayed = (game) => {
    const saved = JSON.parse(JSON.stringify(game.persist()));
    return Game.replay(saved.players, saved.options, saved.commands);
};
const onlineGame = (patch = {}, cpu = false) => definition.create({
    players: [{ name: 'A' }, { name: 'B', isCPU: cpu }],
    settings: { ...definition.settings.defaults(), deckA: 'custom', deckB: 'custom', ...patch },
    random: createRandom(7)
});

describe('デッキの決まり', () => {
    it.each(DECK_KEYS)('%s の中身は使える', (key) => {
        expect(validateDeck(presetCards(key))).toBeNull();
        expect(expandDeck(presetCards(key))).toHaveLength(deckCards(key).length);
    });

    it('40枚ちょうど、イベントは8枚まで。同じ札は何枚でも、学校は混ぜてよい', () => {
        expect(validateDeck({ [charas[0].no]: 40 })).toBeNull();
        expect(validateDeck(mixedDeck(1))).toBeNull();
        expect(validateDeck({ [charas[0].no]: 39 })).toContain('あと1枚');
        expect(validateDeck({ [charas[0].no]: 40, [charas[1].no]: 1 })).toContain('多い');
        expect(deckProblems({ [charas[0].no]: 31, [events[0].no]: 9 })[0]).toContain('イベントは8枚まで');
    });

    it.each([null, [], 'x', { nope: 40 }, { [CARDS[0].no]: -1 }, { [CARDS[0].no]: 1.5 }, { [CARDS[0].no]: '40' }, Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`x${i}`, 1]))])('おかしな中身は断る（%#）', (cards) => {
        expect(validateDeck(cards)).toBeTruthy();
    });

    it('表にないカードは読むときに外す', () => {
        expect(readCards({ [CARDS[0].no]: 3, 'XX-999': 4 })).toEqual({ cards: { [CARDS[0].no]: 3 }, lost: 1 });
    });

    it('山の並びは、中身のキーの順に左右されない', () => {
        const cards = mixedDeck(2);
        expect(expandDeck(Object.fromEntries(Object.entries(cards).reverse()))).toEqual(expandDeck(cards));
    });

    it.each([1, 2, 3])('おまかせで足すと、使えるデッキになる（%i）', (seed) => {
        const filled = fillDeck({ [charas[0].no]: 5 }, createRandom(seed));
        expect(validateDeck(filled)).toBeNull();
        expect(filled[charas[0].no]).toBeGreaterThanOrEqual(5);
    });

    it('一覧は絞り込みと並べ替えができる', () => {
        expect(listCards()).toHaveLength(CARDS.length);
        expect(listCards({ type: 'event' })).toEqual(events.map(c => c.code));
        const serves = listCards({ type: 'chara', sort: 'serve' }).map(code => CARDS[code].points[0] ?? -1);
        expect(serves).toEqual([...serves].sort((a, b) => b - a));
    });
});

describe('デッキの保存', () => {
    let data;
    beforeEach(() => {
        data = new Map();
        globalThis.localStorage = {
            getItem: (key) => data.get(key) ?? null,
            setItem: (key, value) => data.set(key, String(value)),
            removeItem: (key) => data.delete(key)
        };
    });

    it('10個まで保存でき、読み直せる', () => {
        const store = createDeckStore();
        for (let i = 0; i < MAX_DECKS; i++) expect(store.add({ cards: mixedDeck(i) })).toBeTruthy();
        expect(store.add()).toBeNull();
        expect(createDeckStore().list().map(d => d.cards)).toEqual(store.list().map(d => d.cards));
        expect(new Set(store.list().map(d => d.name)).size).toBe(MAX_DECKS);
    });

    it.each(['{', '"x"', '[null,1,{"id":"d1"},{"id":"d1","name":5,"cards":{"XX":3}}]'])('壊れた保存でも止まらない（%s）', (raw) => {
        data.set(DECKS_KEY, raw);
        const store = createDeckStore();
        expect(store.list().length).toBeLessThanOrEqual(1);
        expect(store.add()).toBeTruthy();
    });

    it('組みかけは保存できるが、対戦には使えない', () => {
        const store = createDeckStore();
        const deck = store.add({ name: '途中', cards: { [CARDS[0].no]: 3 } });
        expect(deckChoices(store).find(c => c.value === myValue(deck.id)).disabled).toBe(true);
        expect(deckOptions({ deckA: myValue(deck.id), deckB: 'nekoma' }, store).error).toBeTruthy();
        expect(deckCommand(myValue(deck.id), store)).toBeNull();
    });

    it('自作デッキは中身を記録に入れるので、あとで直しても同じ対局になる', () => {
        const store = createDeckStore();
        const deck = store.add({ name: '混成', cards: mixedDeck(3) });
        const { options } = deckOptions({ deckA: myValue(deck.id), deckB: myValue(deck.id) }, store);
        const game = new Game(players(true), { ...options, seed: 11 });
        store.update(deck.id, { cards: mixedDeck(4) });
        playOut(game);
        store.remove(deck.id);
        expect(replayed(game).match).toEqual(game.match);
    });
});

describe('自作デッキの対局', () => {
    it.each(['easy', 'normal', 'strong'])('CPU は最後まで打てる（%s）', (level) => {
        const libero = charas.find(c => c.points[0] === null);
        const game = new Game(players(true), { seed: 5, deckA: 'custom', customA: { name: 'x', cards: mixedDeck(5) }, deckB: 'custom', customB: { name: 'y', cards: { [libero.no]: 40 } } });
        playOut(game, level);
    });

    it('使えないデッキでは始められない', () => {
        expect(() => new Game(players(), { deckA: 'custom', customA: { name: 'x', cards: {} } })).toThrow();
    });

    it('前の形の設定は、そのまま既製のデッキになる', () => {
        const game = new Game(players(), { seed: 1, deckA: 'nekoma', deckB: 'karasuno' });
        expect(game.decks).toEqual(['nekoma', 'karasuno']);
        expect(createGameView(game, 0).myDeck).toBeNull();
    });
});

describe('オンラインの持ち込み', () => {
    it('設定には中身が入らない', () => {
        const next = definition.settings.validate({ deckA: 'custom', customA: { cards: mixedDeck(1) }, cards: mixedDeck(1) }, definition.settings.defaults());
        expect(Object.keys(next).sort()).toEqual(['cpuLevel', 'deckA', 'deckB']);
        expect(next.deckA).toBe('custom');
    });

    it.each([
        { type: 'deck' }, { type: 'deck', preset: 'nope' }, { type: 'deck', cards: {} }, { type: 'deck', cards: { 'XX-999': 40 } },
        { type: 'deck', cards: { [CARDS[0].no]: 41 } }, { type: 'mulligan', cards: [] }
    ])('使えない持ち込みは断る（%#）', (command) => {
        const game = onlineGame();
        expect(game.applyCommand(0, command)).toBe(false);
        expect(game.commands).toEqual([]);
    });

    it('中身は持ち主にだけ見え、そろってから始まる', () => {
        const game = onlineGame();
        const cards = { [charas[0].no]: 20, [charas[1].no]: 20 };
        expect(game.applyCommand(0, { type: 'deck', name: '<秘密>', cards })).toBe(true);
        expect(game.applyCommand(0, { type: 'deck', preset: 'nekoma' })).toBe(false);
        const check = () => {
            for (const view of [definition.view(game, 1), definition.spectatorView(game)]) {
                const text = JSON.stringify(view);
                expect(text).not.toContain(charas[0].no);
                expect(text).not.toContain('seed');
                expect(view.myDeck).toBeNull();
            }
        };
        check();
        expect(game.phase).toBe('deck');
        expect(game.applyCommand(1, { type: 'deck', preset: 'nekoma' })).toBe(true);
        expect(game.phase).toBe('mulligan');
        check();
        const own = definition.view(game, 0);
        expect(own.myDeck).toHaveLength(totalOf(cards));
        expect(own.players[0].deckLabel).toBe('秘密');
        game.players.forEach(p => { p.isCPU = true; });
        playOut(game);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).match).toEqual(game.match);
    });

    it('待っている間に CPU に替わった席は、既製のデッキを出す', () => {
        const game = onlineGame();
        game.players[1].isCPU = true;
        expect(runCpuStep(game, 1)).toBe(true);
        expect(game.actors()).toEqual([0]);
    });

    it('CPU の席は、持ち込みの設定でもおまかせになる', () => {
        const game = onlineGame({ deckA: 'karasuno' }, true);
        expect(game.phase).toBe('mulligan');
        playOut((game.players[0].isCPU = true, game));
    });
});
