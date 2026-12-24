import { describe, it, expect } from 'vitest';
import Game, { readPlay, legalPlays, beats } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const FOUR = 4; // 数字の番号 4 は「7」

describe('ワイルド（癩子）', () => {
    it('足りない札の代わりになる。ワイルドだけならもとの数字', () => {
        expect(readPlay(['3S', '4S', '5S', '6S', '7H'], null, FOUR).play).toMatchObject({ kind: 'straight', key: 0 });
        expect(readPlay(['9S', '9H', '9D', '7S'], null, FOUR).play).toMatchObject({ kind: 'bomb', key: 6, as: [6] });
        expect(readPlay(['7S', '7H'], null, FOUR).play).toMatchObject({ kind: 'pair', key: 4 });
        expect(readPlay(['x1', '7H'], null, FOUR).why).not.toBeNull();
        expect(readPlay(['9S', '7H'], null).why).not.toBeNull();
    });

    it('挙げた形は、すべて出せる', () => {
        const hand = ['3S', '4S', '5S', '6S', '9D', '9C', 'KD', 'KC', 'KH', 'AD', '2C', 'x1', '7H', '7S', '7D', '8C', 'JD'];
        for (const field of [null, readPlay(['8S', '8H'], null).play]) {
            const plays = legalPlays(hand, field, FOUR);
            expect(plays.length).toBeGreaterThan(0);
            for (const play of plays) {
                const read = readPlay(play.cards, field, FOUR);
                expect(read.why, play.cards.join(' ')).toBeNull();
                expect(beats(read.play, field)).toBe(true);
            }
        }
    });

    it('CPU だけで最後まで進み、記録から再現できる', () => {
        for (let seed = 1; seed <= 3; seed++) {
            const game = new Game(players(true), { seed, rounds: 3, laizi: true });
            for (let i = 0; i < 1500 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                expect(runCpuStep(game, seat, PROFILES[['easy', 'normal', 'strong'][seat]])).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).players.map(p => p.score)).toEqual(game.players.map(p => p.score));
        }
    });

    it('設定なしの対局は、ワイルドを持たない。部屋で選べる', () => {
        expect(new Game(players(), { seed: 1 }).publicState().laizi).toBeUndefined();
        const game = definition.create({ players: players(), settings: { ...definition.settings.defaults(), laizi: 'on' }, random: () => 0.5 });
        expect(game.publicState().laizi).toBeGreaterThanOrEqual(0);
    });
});
