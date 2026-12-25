import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const finish = (game, level = 'normal') => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
    return game;
};

describe('3人・4人', () => {
    it('配る枚数：5枚ずつで、1枚をクリブに出す。3人はクリブに1枚を直接配る', () => {
        [3, 4].forEach(n => {
            const game = new Game(people(n), { seed: 3 });
            expect(game.players.map(p => p.hand.length)).toEqual(Array(n).fill(5));
            expect(game.crib.length).toBe(n === 3 ? 1 : 0);
            expect(game.applyCommand(0, { type: 'crib', cards: game.players[0].hand.slice(0, 2) })).toBe(false);
            for (let seat = 0; seat < n; seat++) expect(game.applyCommand(seat, { type: 'crib', cards: [game.players[seat].hand[0]] })).toBe(true);
            expect(game.crib.length).toBe(4);
            if (game.phase === 'play') expect(game.turn).toBe((game.dealer + 1) % n);
        });
    });

    it('どの強さでも終局まで進み、記録から再現できる', () => {
        [3, 4].forEach(n => ['easy', 'normal', 'strong'].forEach(level => {
            const game = finish(new Game(people(n), { seed: 11, target: 61 }), level);
            expect(game.isOver()).toBe(true);
            const restored = Game.replay(people(n), game.options, game.commands);
            expect(restored.players).toEqual(game.players);
            expect(restored.winners).toEqual(game.winners);
        }));
    });

    it('4人は向かい合う2人が同じ点で、2人そろって勝つ。数える順は親の左から', () => {
        const game = new Game(people(4), { seed: 5 });
        const owners = [];
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            if (game.phase === 'show' && game.round === 1 && owners.length === game.show.step) owners.push((game.show.owner - game.dealer + 4) % 4);
            runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
            expect(game.players[0].score).toBe(game.players[2].score);
            expect(game.players[1].score).toBe(game.players[3].score);
        }
        expect(owners).toEqual([1, 2, 3, 0, 0]);
        expect(game.winners.length).toBe(2);
        expect(Math.abs(game.winners[0] - game.winners[1])).toBe(2);
    });

    it('CPU は見えない札を入れ替えても同じ手を選び、ビューにほかの人の札はない', () => {
        const game = new Game(people(3), { seed: 7 });
        for (let steps = 0; steps < 40 && !game.isOver(); steps++) {
            const seat = cpuActors(game)[0];
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const saved = { deck: game.deck, hands: game.players.map(p => p.hand) };
            const hidden = [...game.deck, ...game.players.flatMap(p => (p.id === seat ? [] : p.hand))].reverse();
            game.players.forEach(p => { if (p.id !== seat) p.hand = hidden.splice(0, p.hand.length); });
            game.deck = hidden;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            game.deck = saved.deck;
            game.players.forEach((p, i) => { p.hand = saved.hands[i]; });
            const view = createGameView(game, seat);
            expect(view.hand).toEqual(game.players[seat].hand);
            expect(JSON.stringify(view)).not.toContain('"hands"');
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('オンラインは2〜4人で始まり、抜けた人の扱いを設定で選ぶ', () => {
        const create = (n) => definition.create({ players: people(n), settings: definition.settings.defaults(), random: createRandom(1) });
        [2, 3, 4].forEach(n => expect(create(n).players.length).toBe(n));
        expect(definition.leaveEffect({})).toBe('lose');
        expect(definition.leaveEffect({ leave: 'cpu' })).toBe('cpu');
    });
});
