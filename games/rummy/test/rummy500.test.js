import { describe, it, expect } from 'vitest';
import Game, { takeableCards, laidPoints, meldShape, handPoints500, bestArrangement, DECK } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));

// 手札と場を決めた形にする
function setUp(hand, pile) {
    const game = new Game(players(3), { seed: 1, rummy500: true });
    game.players[0].hand = [...hand];
    game.pile = [...pile];
    game.turn = 0;
    game.phase = 'draw';
    return game;
}

describe('ラミー500', () => {
    it('2人は13枚、3人以上は7枚を配る', () => {
        expect(new Game(players(2), { seed: 1, rummy500: true }).players[0].hand).toHaveLength(13);
        expect(new Game(players(4), { seed: 1, rummy500: true }).players[0].hand).toHaveLength(7);
    });

    it('A は15点、A-2-3 のランでは1点', () => {
        expect(handPoints500(['AS', 'KD', '4C'])).toBe(29);
        expect(laidPoints(meldShape(['AS', '2S', '3S']), 'AS')).toBe(1);
        expect(laidPoints(meldShape(['QS', 'KS', 'AS']), 'AS')).toBe(15);
    });

    it('深く取った札は、先に組に使う。置いた点は出した人に入る', () => {
        const game = setUp(['3H', '4H', '9C', 'KD'], ['2S', '5H', '8D']);
        expect(takeableCards(game.pile, game.players[0].hand, game.table, 10)).toEqual(['5H', '8D']);
        expect(game.applyCommand(0, { type: 'draw', from: 'discard', card: '2S' })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw', from: 'discard', card: '5H' })).toBe(true);
        expect(game.pile).toEqual(['2S']);
        expect(game.must).toBe('5H');
        expect(game.applyCommand(0, { type: 'discard', card: 'KD' })).toBe(false);
        expect(game.applyCommand(0, { type: 'meld', cards: ['3H', '4H', '5H'] })).toBe(true);
        expect(game.must).toBe(null);
        expect(game.laid[0]).toBe(12);
        expect(game.applyCommand(0, { type: 'discard', card: '8D' })).toBe(true);
    });

    it('どの強さでも500点まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(2), { seed: 7, rummy500: true });
            for (let i = 0; i < 20000 && !game.isOver(); i++) expect(runCpuStep(game, game.turn, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(Math.max(...game.players.map(p => p.score))).toBeGreaterThanOrEqual(500);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
        }
    });

    it('ほかの人の手札はビューに入れない。ヒントは打てる手を返す', () => {
        const game = new Game(players(2), { seed: 7, rummy500: true });
        const text = JSON.stringify(createGameView(game, 0));
        for (const card of game.players[1].hand) expect(text).not.toContain(`"${card}"`);
        expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
    });

    it('手札がとても多くても、組分けがすぐ終わる', () => {
        expect(bestArrangement([...DECK], true).deadwood).toEqual([]);
    });

    it('部屋の設定で選ぶ', () => {
        const settings = definition.settings.validate({ rule: '500' }, definition.settings.defaults());
        expect(definition.create({ players: players(3), settings, random: () => 0.3 }).options.rummy500).toBe(true);
    });
});
