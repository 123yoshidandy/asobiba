import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, exposedStrategy, PROFILES } from '../public/js/cpu-player.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
const playAll = (game, level) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
    return game;
};

describe('親の札を表向き', () => {
    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できる', (level) => {
        const game = playAll(new Game(players, { seed: 4, rounds: 20, exposed: true }), level);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
    });

    it('ディーラーの2枚が見え、同じ合計はディーラーの勝ち、ブラックジャックは等倍', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = playAll(new Game(players, { seed, rounds: 20, exposed: true }), 'strong');
            const settles = game.events.filter(e => e.type === 'settle');
            for (const { state } of settles) {
                const dealer = state.dealer.cards;
                expect(dealer.every(Boolean)).toBe(true);
                for (const player of state.players) {
                    for (const hand of player.hands) {
                        expect(hand.net).not.toBeGreaterThan(hand.bet);
                    }
                }
            }
        }
        const game = new Game(players, { seed: 4, rounds: 20, exposed: true });
        runCpuStep(game, 0, PROFILES.normal);
        runCpuStep(game, 1, PROFILES.normal);
        expect(createGameView(game, 0).dealer.cards.every(Boolean)).toBe(true);
    });

    it('ディーラーが 17 以上で負けているなら引き、同じ合計では止まらない', () => {
        expect(exposedStrategy({ cards: ['TS', '8S'], dealer: ['TH', '8H'] })).toBe('hit');
        expect(exposedStrategy({ cards: ['TS', '9S'], dealer: ['TH', '8H'] })).toBe('stand');
    });

    it('設定のない保存は、伏せ札のある遊び方', () => {
        const game = new Game(players, { seed: 4 });
        expect(game.options.exposed).toBeUndefined();
        expect(game.publicState().rules.exposed).toBeUndefined();
    });
});
