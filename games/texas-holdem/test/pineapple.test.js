import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { holePercentile, keepPair } from '../public/js/hand.js';
import { runCpuStep, cpuActors, suggest, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { makeGame, players, passive } from './helpers.js';

const toFlop = (game) => { for (let i = 0; i < 40 && game.phase === 'bet' && game.board.length === 0; i++) passive(game); };

describe('パイナップル', () => {
    it('3枚配り、フロップのあと全員が1枚捨ててから賭ける', () => {
        const game = makeGame(1, 3, { holeCards: 3 });
        expect(game.players.map(p => p.hole.length)).toEqual([3, 3, 3]);
        toFlop(game);
        expect(game.phase).toBe('discard');
        expect(game.actors()).toEqual([0, 1, 2]);
        const card = game.players[1].hole[0];
        expect(game.applyCommand(1, { type: 'discard', card: 'XX' })).toBe(false);
        expect(game.applyCommand(1, { type: 'discard', card })).toBe(true);
        expect(game.applyCommand(1, { type: 'discard', card: game.players[1].hole[0] })).toBe(false);
        game.applyCommand(0, suggest(game, 0));
        game.applyCommand(2, suggest(game, 2));
        expect(game.phase).toBe('bet');
        expect(game.players.map(p => p.hole.length)).toEqual([2, 2, 2]);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).players.map(p => p.hole)).toEqual(game.players.map(p => p.hole));
    });

    it('捨てた札は、ほかの人のビューにもログにも出ない', () => {
        const game = makeGame(2, 3, { holeCards: 3 });
        toFlop(game);
        const card = game.players[1].hole[2];
        game.applyCommand(1, { type: 'discard', card });
        for (const seat of [0, 2, null]) expect(JSON.stringify(createGameView(game, seat))).not.toContain(`"${card}"`);
        expect(game.logs.join()).not.toContain(card);
    });

    it('フロップで強い2枚を残す。3枚の目安は、いちばん良い組', () => {
        expect(keepPair(['AS', '2D', 'AH'], ['KS', '7H', '3C'])).toEqual(['AS', 'AH']);
        expect(holePercentile(['AS', '2D', 'AH'])).toBe(holePercentile(['AS', 'AH']));
    });

    it('CPU だけの対局が終わりまで進み、記録から再現できる', () => {
        const game = new Game(players(6, true), { seed: 3, hands: 10, holeCards: 3, shortDeck: true });
        for (let i = 0; i < 4000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            expect(runCpuStep(game, seat, PROFILES[['easy', 'normal', 'strong'][seat % 3]])).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
    });

    it('部屋で選べる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { holeCards: '3' } });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.holeCards).toBe(3);
        expect(view.hand).toHaveLength(3);
    });
});
