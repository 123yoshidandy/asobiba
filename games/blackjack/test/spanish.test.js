import { describe, it, expect } from 'vitest';
import Game, { SPANISH_DECK, spanishBonus } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const seats = [{ name: 'A' }, { name: 'B', isCPU: true }];
const spanish = (options = {}) => new Game(seats, { seed: 1, spanish: true, ...options });

describe('スパニッシュ21', () => {
    it('10 を抜いた48枚の組を使い、親の札を2枚見せる遊びとは組み合わせない', () => {
        expect(SPANISH_DECK).toHaveLength(48);
        const game = spanish({ decks: 1, exposed: true });
        expect(game.shoe).toHaveLength(48);
        expect(game.options.exposed).toBeUndefined();
        expect(createGameView(game, 0).rules.spanish).toBe(true);
        const plain = new Game(seats, { seed: 1, decks: 1 });
        expect(plain.shoe).toHaveLength(52);
        expect(plain.options.spanish).toBeUndefined();
    });

    it('21 の配当', () => {
        expect(spanishBonus(['2S', '3S', '4H', '5D', '7C']).pays).toBe(1.5);
        expect(spanishBonus(['2S', '2H', '3S', '4H', '3D', '7C']).pays).toBe(2);
        expect(spanishBonus(['6S', '7S', '8S']).pays).toBe(3);
        expect(spanishBonus(['7H', '7H', '7H']).pays).toBe(2);
        expect(spanishBonus(['6H', '7S', '8S']).pays).toBe(1.5);
        expect(spanishBonus(['KS', '5S', '6S'])).toBeNull();
    });

    it('21 は親の 21 にも勝ち、ダブルした手には配当がない', () => {
        const game = spanish();
        const hand = { cards: ['6S', '7S', '8S'], bet: 100, fromSplit: false };
        expect(game.judge(hand, 100, ['KH', '5H', '6H'])).toEqual({ outcome: 'win', back: 400, bonus: '6-7-8' });
        expect(game.judge({ ...hand, doubled: true }, 100, ['KH', '5H', '6H'])).toEqual({ outcome: 'win', back: 200 });
        expect(game.judge({ cards: ['AS', 'KS'], fromSplit: false }, 100, ['AH', 'QH'])).toEqual({ outcome: 'blackjack', back: 250 });
    });

    it('CPU どうしの対局が終わり、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            for (const dealers of [1, 2]) {
                const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3, spanish: true, dealers, rounds: 30, decks: 1 });
                let steps = 0;
                while (!game.isOver() && steps++ < 2000) expect(runCpuStep(game, game.actors()[0], profile)).toBe(true);
                expect(game.isOver()).toBe(true);
                expect(Game.replay(game.persist().players, game.options, game.commands).players).toEqual(game.players);
            }
        }
    });

    it('部屋の設定は、あとから選んだ方を残す', () => {
        const base = definition.settings.defaults();
        expect(definition.settings.validate({ spanish: 'on' }, { ...base, exposed: 'on' })).toMatchObject({ spanish: 'on', exposed: 'off' });
        expect(definition.settings.validate({ exposed: 'on' }, { ...base, spanish: 'on' })).toMatchObject({ spanish: 'off', exposed: 'on' });
    });
});
