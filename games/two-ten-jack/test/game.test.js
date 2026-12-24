import { describe, it, expect } from 'vitest';
import Game, { DECK, SPEC, legalCards, winnerIndex, sumPoints } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const players = () => [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
const trick = (first, second, suit) => [{ seat: 0, card: first, ...(suit ? { suit } : {}) }, { seat: 1, card: second }];
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 4000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};

describe('札と点', () => {
    it('1組の点の合計は +5', () => {
        expect(DECK.length).toBe(52);
        expect(sumPoints(DECK)).toBe(5);
    });

    it('同じマーク、なければ切り札。スペードのAはどちらでもある', () => {
        expect(legalCards(['C3', 'H4', 'D5'], trick('C9', 'x').slice(0, 1))).toEqual(['C3']);
        expect(legalCards(['H4', 'D5', SPEC], trick('C9', 'x').slice(0, 1))).toEqual(['H4', SPEC]);
        expect(legalCards(['D5', SPEC, 'C2'], [{ seat: 0, card: 'H3' }])).toEqual([SPEC]);
        expect(legalCards(['S5', SPEC, 'H2'], [{ seat: 0, card: 'S3' }])).toEqual(['S5', SPEC]);
        expect(legalCards(['D5', 'C2'], [{ seat: 0, card: 'H3' }])).toEqual(['D5', 'C2']);
        expect(legalCards(['S5', 'H7'], [{ seat: 0, card: SPEC, suit: 'S' }])).toEqual(['S5']);
    });

    it('スペードのAが最強、次にハート、次に最初のマーク', () => {
        expect(winnerIndex(trick('H14', SPEC))).toBe(1);
        expect(winnerIndex(trick('C14', 'H2'))).toBe(1);
        expect(winnerIndex(trick('C5', 'D14'))).toBe(0);
        expect(winnerIndex(trick('C5', 'C9'))).toBe(1);
        expect(winnerIndex(trick(SPEC, 'S13', 'S'))).toBe(0);
    });
});

describe('進行', () => {
    it.each([['31'], ['16'], ['1']])('CPU だけの対局が、目標 %s で終わる', (target) => {
        const game = autoPlay(new Game(players(), { seed: 4, target }));
        expect(game.isOver()).toBe(true);
        expect(game.winners.length).toBeGreaterThan(0);
        game.history.forEach(h => expect(h.points[0] + h.points[1]).toBe(5));
    });

    it('相手の手札・山札・シードはビューに入らない', () => {
        const game = new Game(players(), { seed: 2 });
        const text = JSON.stringify(createGameView(game, 0));
        [...game.hands[1], ...game.stock].forEach(card => expect(text).not.toContain(`"${card}"`));
        expect(text).not.toContain('seed');
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(), { seed: 7, target: '16' }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.scores).toEqual(game.scores);
        expect(again.history).toEqual(game.history);
    });
});
