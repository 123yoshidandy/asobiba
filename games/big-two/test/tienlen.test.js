import { describe, it, expect } from 'vitest';
import Game, { analyzeTien, beatsTien, legalTien } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));
const kind = cards => analyzeTien(cards)?.kind ?? null;

describe('ティエンレン', () => {
    it('出せる形（階段と連続ペアに 2 は入れない）', () => {
        expect(kind(['5S', '5H'])).toBe('pair');
        expect(kind(['7S', '7C', '7D', '7H'])).toBe('quad');
        expect(kind(['QS', 'KS', 'AS'])).toBe('run');
        expect(kind(['KS', 'AS', '2S'])).toBe(null);
        expect(kind(['3S', '3C', '4D', '4H', '5S', '5C'])).toBe('pairrun');
    });

    it('マークは ♠<♣<♦<♥。同じ形・同じ枚数で比べる', () => {
        expect(beatsTien(analyzeTien(['7H']), analyzeTien(['7D']))).toBe(true);
        expect(beatsTien(analyzeTien(['7S']), analyzeTien(['7C']))).toBe(false);
        expect(beatsTien(analyzeTien(['4S', '5S', '6S', '7S']), analyzeTien(['3S', '4C', '5C']))).toBe(false);
    });

    it('2 を切る', () => {
        const single = analyzeTien(['2H']);
        const pair = analyzeTien(['2S', '2H']);
        const quad = analyzeTien(['8S', '8C', '8D', '8H']);
        const three = analyzeTien(['4S', '4D', '5C', '5H', '6S', '6C']);
        const four = analyzeTien(['4S', '4D', '5C', '5H', '6S', '6C', '7S', '7C']);
        expect([beatsTien(quad, single), beatsTien(three, single), beatsTien(quad, pair), beatsTien(three, pair), beatsTien(four, pair)])
            .toEqual([true, true, false, false, true]);
        expect(beatsTien(quad, analyzeTien(['AH']))).toBe(false);
        expect(legalTien(['8S', '8C', '8D', '8H', '3S'], single).map(p => p.kind)).toEqual(['quad']);
    });

    it('パスした人は、場が流れるまで番が回らない', () => {
        const game = new Game(players(3), { seed: 5, tienlen: true });
        const first = game.turn;
        expect(game.applyCommand(first, { type: 'play', cards: [game.opening] })).toBe(true);
        const second = game.turn;
        expect(game.applyCommand(second, { type: 'pass' })).toBe(true);
        const third = game.turn;
        const higher = game.legalFor(third).find(p => p.count === 1);
        expect(game.applyCommand(third, { type: 'play', cards: higher.cards })).toBe(true);
        expect(game.turn).toBe(first);
        expect(game.applyCommand(first, { type: 'pass' })).toBe(true);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(third);
    });

    it('どの人数・強さでも終わり、失点は残り枚数。2局目は上がった人から。記録から再現できる', () => {
        for (const n of [2, 4]) {
            for (const level of ['easy', 'normal', 'strong']) {
                const game = new Game(players(n), { seed: 21, rounds: 3, tienlen: true });
                for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.turn, PROFILES[level])).toBe(true);
                expect(game.isOver()).toBe(true);
                for (const e of game.events.filter(x => x.type === 'roundEnd')) expect(e.delta).toEqual(e.hands.map(h => h.length));
                const saved = game.persist();
                expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
            }
        }
    });

    it('部屋の設定で選べる。ビューにほかの人の手札を入れない', () => {
        const settings = definition.settings.validate({ rule: 'tienlen' }, definition.settings.defaults());
        const game = definition.create({ players: players(4), settings, random: () => 0.25 });
        expect(game.options.tienlen).toBe(true);
        const view = createGameView(game, 0, { events: false });
        expect(view.tienlen).toBe(true);
        const text = JSON.stringify({ ...view, logs: [] });
        for (const card of game.players[1].hand) {
            if (card !== game.opening) expect(text).not.toContain(`"${card}"`);
        }
    });
});
