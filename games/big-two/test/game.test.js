import { describe, it, expect } from 'vitest';
import Game, { analyzePlay, beats, penaltyOf, DECK } from '../public/js/game.js';
import { makeGame, setup, play, pass, snapshot } from './helpers.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const kind = (cards) => analyzePlay(cards)?.kind ?? null;
const wins = (a, b) => beats(analyzePlay(a), analyzePlay(b));

describe('役', () => {
    it('1・2・3・5枚の形を見分ける', () => {
        expect(kind(['3D'])).toBe('single');
        expect(kind(['5D', '5S'])).toBe('pair');
        expect(kind(['5D', '5S', '5H'])).toBe('triple');
        expect(kind(['3D', '4C', '5H', '6S', '7D'])).toBe('straight');
        expect(kind(['JD', 'QC', 'KH', 'AS', '2D'])).toBe('straight');
        expect(kind(['AD', '2C', '3H', '4S', '5D'])).toBe(null);
        expect(kind(['3H', '6H', '9H', 'JH', 'KH'])).toBe('flush');
        expect(kind(['QD', 'QC', 'QS', '5D', '5H'])).toBe('fullhouse');
        expect(kind(['9D', '9C', '9H', '9S', '4C'])).toBe('four');
        expect(kind(['8S', '9S', 'TS', 'JS', 'QS'])).toBe('straightflush');
        expect(kind(['8S', '9S'])).toBe(null);
        expect(kind(['9D', '9C', '9H', '9S'])).toBe(null);
    });

    it('2 がいちばん強く、同じ数字はマークで決まる', () => {
        expect(wins(['2D'], ['AS'])).toBe(true);
        expect(wins(['7S'], ['7H'])).toBe(true);
        expect(wins(['7C'], ['7H'])).toBe(false);
        expect(wins(['7C', '7S'], ['7D', '7H'])).toBe(true);
        expect(wins(['8D', '8C'], ['7H', '7S'])).toBe(true);
        expect(wins(['8D'], ['7H', '7S'])).toBe(false);
    });

    it('5枚の役の強さ', () => {
        const fives = [['4D', '5C', '6H', '7S', '8D'], ['3H', '6H', '9H', 'JH', 'QH'], ['4D', '4C', '4S', '5D', '5H'], ['3D', '3C', '3H', '3S', '4C'], ['3S', '4S', '5S', '6S', '7S']];
        for (let i = 1; i < fives.length; i++) expect(wins(fives[i], fives[i - 1])).toBe(true);
        expect(wins(['4D', '5C', '6H', '7S', '8S'], ['4H', '5H', '6D', '7D', '8H'])).toBe(true);
        expect(wins(['3S', '4S', '5S', '6S', 'AS'], ['8H', '9H', 'JH', 'QH', 'KH'])).toBe(true);
    });

    it('失点は、10枚以上で2倍、13枚で3倍', () => {
        expect([1, 9, 10, 12, 13].map(penaltyOf)).toEqual([1, 9, 20, 24, 39]);
    });
});

describe('進行', () => {
    it('13枚ずつ配り、いちばん弱い札の持ち主が、その札を含めて始める', () => {
        for (const count of [2, 3, 4]) {
            const game = makeGame(count, { count });
            expect(game.players.map(p => p.hand.length)).toEqual(Array(count).fill(13));
            expect(game.players[game.turn].hand).toContain(game.opening);
            if (count === 4) expect(game.opening).toBe(DECK[0]);
            const other = game.players[game.turn].hand.find(c => c !== game.opening);
            expect(play(game, game.turn, [other])).toBe(false);
            expect(play(game, game.turn, [game.opening])).toBe(true);
        }
    });

    it('パスしても次の番で出せる。ほかの全員がパスすると場が流れる', () => {
        const game = makeGame(1, { count: 3 });
        setup(game, { hands: [['4D', '9D'], ['3C', '5C'], ['6C', '7C']] });
        expect(pass(game, 0)).toBe(false);
        expect(play(game, 0, ['4D'])).toBe(true);
        expect(pass(game, 1)).toBe(true);
        expect(play(game, 2, ['6C'])).toBe(true);
        expect(pass(game, 0)).toBe(true);
        expect(pass(game, 1)).toBe(true);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(2);
    });

    it('出しきると局が終わり、失点の少ない人が勝つ', () => {
        const game = makeGame(1, { count: 2 });
        setup(game, { hands: [['4D'], ['5C', '6C']] });
        expect(play(game, 0, ['4D'])).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.score)).toEqual([0, 2]);
        expect(game.winners).toEqual([0]);
    });

    it.each([2, 3, 4])('CPU だけで最後まで進み、記録からの再現で同じになる（%i人）', (count) => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(count * 11, { count, rounds: 3, cpu: true });
            for (let i = 0; i < 2000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(snapshot(Game.replay(players, options, commands))).toBe(snapshot(game));
        }
    });

    it('ビューには、ほかの人の手札とシードを入れない', () => {
        const game = makeGame(9, { count: 4 });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.every(p => !('hand' in p))).toBe(true);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
    });
});
