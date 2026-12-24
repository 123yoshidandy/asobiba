import { describe, it, expect } from 'vitest';
import Game, { SWAP_EVERY } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, memoryOf, PROFILES } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));
const playAll = (game, level) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) runCpuStep(game, game.turn, PROFILES[level]);
    return game;
};

describe('入れ替え', () => {
    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できる', (level) => {
        const game = playAll(new Game(players(2), { seed: 11, count: 24, swap: true }), level);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.cards).toEqual(game.cards);
        expect(again.winners).toEqual(game.winners);
    });

    it('3手ごとに伏せた2枚が入れ替わり、覚えた札は入れ替わった先に付いていく', () => {
        const game = new Game(players(2), { seed: 3, count: 52, swap: true });
        const before = [...game.cards];
        while (game.turns < SWAP_EVERY) runCpuStep(game, game.turn, PROFILES.normal);
        const event = game.events.find(e => e.type === 'swap');
        const [a, b] = event.indexes;
        expect(game.cards[a]).toBe(before[b]);
        expect(game.cards[b]).toBe(before[a]);
        for (const [index, card] of memoryOf(game, 0, { span: 99 })) expect(game.cards[index]).toBe(card);
        expect(createGameView(game, 0).swap).toBe(true);
    });

    it('設定のない保存は、入れ替えない', () => {
        const game = playAll(new Game(players(2), { seed: 3, count: 24 }), 'normal');
        expect(game.options.swap).toBeUndefined();
        expect(game.events.some(e => e.type === 'swap')).toBe(false);
    });
});
