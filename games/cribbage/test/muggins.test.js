import { describe, it, expect } from 'vitest';
import Game, { scoreHand, cardValue, COUNT_LIMIT } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const players = (cpu) => [{ name: 'A', isCPU: cpu }, { name: 'B', isCPU: cpu }];

// ショウの申告待ちまで進める
function toCount(options = {}) {
    const game = new Game(players(false), { seed: 4, muggins: true, ...options });
    let steps = 0;
    while (!game.counting() && steps++ < 100) {
        const seat = game.actors()[0];
        const hand = game.players[seat].hand;
        if (game.phase === 'crib') game.applyCommand(seat, { type: 'crib', cards: hand.slice(0, 2) });
        else game.applyCommand(seat, { type: 'play', card: hand.find(c => game.count + cardValue(c) <= COUNT_LIMIT) });
    }
    return game;
}
const actual = (game) => scoreHand(game.show.cards, game.starter, { crib: game.show.kind === 'crib' }).total;

describe('自分で数える（マギンズ）', () => {
    it('申告するまで内訳と合計を出さず、数える人だけが申告できる', () => {
        const game = toCount();
        const view = createGameView(game, 1 - game.show.owner);
        expect(view.show.total).toBeNull();
        expect(view.show.items).toEqual([]);
        expect(game.applyCommand(1 - game.show.owner, { type: 'count', points: 0 })).toBe(false);
        expect(game.applyCommand(game.show.owner, { type: 'next' })).toBe(false);
        expect(game.applyCommand(game.show.owner, { type: 'count', points: 30 })).toBe(false);
    });

    it('数え落としと数えすぎの差は、相手に入る', () => {
        for (const diff of [-2, 3]) {
            const game = toCount();
            const total = actual(game);
            const points = Math.max(0, total + diff);
            const { owner } = game.show;
            const before = game.players.map(p => p.score);
            expect(game.applyCommand(owner, { type: 'count', points })).toBe(true);
            expect(game.players[owner].score - before[owner]).toBe(Math.min(points, total));
            expect(game.players[1 - owner].score - before[1 - owner]).toBe(Math.abs(points - total));
        }
    });

    it('CPU どうしで終局まで進み、記録から再現できる。設定がなければ今までどおり', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game(players(true), { seed: 9, target: 61, muggins: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 2000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(Game.replay(game.persist().players, game.options, game.commands).players).toEqual(game.players);
        }
        expect(new Game(players(true), { seed: 9 }).options).toEqual({ seed: 9, target: 121 });
    });
});
