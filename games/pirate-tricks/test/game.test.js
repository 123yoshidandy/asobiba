import { describe, it, expect } from 'vitest';
import Game, { DECK, ROUNDS, winnerIndex, bonusOf, legalCards, roundPoints } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const plays = (...cards) => cards.map((card, seat) => (card.startsWith('T:') ? { seat, card: 'T', as: card.slice(2) } : { seat, card }));
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};

describe('場を取る札', () => {
    it.each([
        [['g3', 'g9', 'y14'], 1], [['g9', 'k1', 'g14'], 1], [['k5', 'P1', 'k14'], 1], [['P1', 'P2', 'g14'], 0],
        [['P1', 'K', 'g14'], 1], [['K', 'P1', 'M1'], 2], [['M1', 'K', 'g1'], 0], [['M1', 'P1', 'k14'], 1], [['k14', 'M2', 'g2'], 1],
        [['E1', 'y2', 'y8'], 2], [['E1', 'E2', 'E3'], 0], [['T:pirate', 'K', 'g1'], 1], [['T:escape', 'g1', 'g2'], 2]
    ])('%j は %i 番目の勝ち', (cards, expected) => {
        expect(winnerIndex(plays(...cards))).toBe(expected);
    });

    it('同じ色は従い、特別な札はいつでも出せる', () => {
        const hand = ['g2', 'y3', 'k4', 'P1'];
        expect(legalCards(hand, plays('g9'))).toEqual(['g2', 'P1']);
        expect(legalCards(hand, plays('E1', 'y9'))).toEqual(['y3', 'P1']);
        expect(legalCards(hand, plays('P2', 'g9'))).toEqual(hand);
    });

    it('点と足し点', () => {
        expect(roundPoints(2, 2, 5, 30)).toBe(70);
        expect(roundPoints(2, 0, 5, 30)).toBe(-20);
        expect(roundPoints(0, 0, 7, 0)).toBe(70);
        expect(roundPoints(0, 1, 7, 0)).toBe(-70);
        expect(bonusOf(plays('P1', 'K', 'g14'))).toBe(40);
        expect(bonusOf(plays('K', 'P1', 'M1'))).toBe(40);
        expect(bonusOf(plays('M1', 'P1', 'k14'))).toBe(40);
    });
});

describe('進行', () => {
    it.each([3, 4, 6])('%i人の CPU だけの対局が10回戦で終わる', (n) => {
        const game = autoPlay(new Game(players(n), { seed: n }));
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(ROUNDS);
        expect(game.winners.length).toBeGreaterThan(0);
        expect(DECK.length).toBe(70);
    });

    it('宣言は全員がそろうまで、ほかの人のビューに入らない', () => {
        const game = new Game(players(3), { seed: 1 });
        expect(game.applyCommand(0, { type: 'bid', value: 1 })).toBe(true);
        expect(createGameView(game, 1).bids).toEqual([null, null, null]);
        expect(createGameView(game, 1).bidDone).toEqual([true, false, false]);
        expect(createGameView(game, 0).bids[0]).toBe(1);
        expect(game.applyCommand(0, { type: 'bid', value: 0 })).toBe(false);
        expect(game.applyCommand(1, { type: 'bid', value: 2 })).toBe(false);
    });

    it('ほかの人の手札とシードはビューに入らない', () => {
        const game = new Game(players(4), { seed: 3 });
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        game.hands.slice(1).flat().forEach(card => expect(text).not.toContain(`"${card}"`));
        expect(text).not.toContain('seed');
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(4), { seed: 9 }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.scores).toEqual(game.scores);
        expect(again.history).toEqual(game.history);
    });
});
