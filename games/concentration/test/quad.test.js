import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('4枚そろえ', () => {
    it('同じ数字が4枚ずつ。ジョーカーは入らない', () => {
        const game = new Game(players, { seed: 1, count: 54, quad: true });
        expect(game.size).toBe(4);
        expect(game.cards).toHaveLength(52);
        expect(new Game(players, { seed: 1 }).options).toEqual({ seed: 1, count: 52 });
    });

    it('4枚そろうまで取れず、CPU 同士で最後まで進み、記録から同じ結果になる。伏せた札は届かない', () => {
        const game = new Game(players, { seed: 4, count: 24, quad: true });
        expect(createGameView(game, 0).cards).toBeUndefined();
        for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.strong);
        expect(game.isOver()).toBe(true);
        expect(game.players.reduce((sum, p) => sum + p.cards.length, 0)).toBe(24);
        expect(game.players.every(p => p.cards.length % 4 === 0)).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
    });

    it('やさしいどうしでも、52枚が終わる（長引くと、見た札を使う）', () => {
        for (const mode of [{ quad: true }, { triple: true }]) {
            const game = new Game(players, { seed: 2, count: 52, ...mode });
            for (let i = 0; i < 3000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.easy);
            expect(game.isOver(), JSON.stringify(mode)).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).lastMatchTurn).toBe(game.lastMatchTurn);
        }
    });

    it('部屋の設定で選べる', () => {
        const settings = definition.settings.validate({ triple: 'quad' }, definition.settings.defaults());
        expect(settings.triple).toBe('quad');
        expect(definition.settings.validate({ count: 24 }, settings).triple).toBe('quad');
        expect(definition.create({ players, random: () => 0.5, settings }).size).toBe(4);
    });
});
