import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));

describe('スコポーネ', () => {
    it('4人に10枚ずつ配り、場は空で始まる', () => {
        const game = new Game(players(4), { seed: 2, scopone: true });
        expect(game.players.map(p => p.hand.length)).toEqual([10, 10, 10, 10]);
        expect(game.table).toEqual([]);
        expect(() => new Game(players(3), { seed: 2, scopone: true })).toThrow();
    });

    it('どの強さでも終わり、点は組に入る。記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(4), { seed: 6, target: 11, scopone: true });
            for (let i = 0; i < 1000 && !game.isOver(); i++) expect(runCpuStep(game, game.turn, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const [a, b, c, d] = game.players.map(p => p.score);
            expect([c, d]).toEqual([a, b]);
            expect(game.winners.length % 2).toBe(0);
            expect(game.lastRound.details.teams).toBe(true);
            expect(game.lastRound.details.cards.counts.reduce((x, y) => x + y)).toBe(40);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
        }
    });

    it('味方の手札もビューに入れない', () => {
        const game = new Game(players(4), { seed: 6, scopone: true });
        const text = JSON.stringify(createGameView(game, 0));
        for (const seat of [1, 2, 3]) {
            for (const card of game.players[seat].hand) expect(text).not.toContain(`"${card}"`);
        }
    });

    it('部屋の設定で選ぶと、4人でないと始められない', () => {
        const settings = definition.settings.validate({ rule: 'scopone' }, definition.settings.defaults());
        const lobby = n => ({ settings, players: players(n) });
        expect(definition.canStart(lobby(2))).toContain('4人');
        expect(definition.canStart(lobby(4))).toBe(null);
        expect(definition.create({ players: players(4), settings, random: () => 0.3 }).options.scopone).toBe(true);
    });
});
