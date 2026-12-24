import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, setup, playCards } from './helpers.js';

const playOut = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
    return game;
};

describe('渡す枚数と、全部取ったときの点', () => {
    it('指定のない保存は、今までと同じ形', () => {
        const game = new Game(players(), { seed: 1 });
        expect(game.persist().options).toEqual({ seed: 1 });
        expect(createGameView(game, 0).passCount).toBeUndefined();
        expect(createGameView(game, 0).moon).toBeUndefined();
    });

    it('どの枚数でも終局まで進み、記録から再現できる', () => {
        for (const passCount of [0, 1, 2]) {
            const game = playOut(new Game(players(true), { seed: 3, passCount }));
            expect(game.isOver()).toBe(true);
            game.commands.filter(c => c.command.type === 'pass').forEach(c => expect(c.command.cards).toHaveLength(passCount));
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
        }
    });

    it('「自分−26」は、取った人の失点が減る', () => {
        const game = new Game(players(), { seed: 1, moon: 'subtract' });
        setup(game, { hands: [['AH'], ['2C'], ['3C'], ['4C']], turn: 0, trickNo: 13, broken: true });
        game.players[0].taken = ['QS', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH'];
        playCards(game, ['AH', '2C', '3C', '4C']);
        expect(game.events.find(e => e.type === 'roundEnd').added).toEqual([-26, 0, 0, 0]);
    });

    it('部屋の設定で選べる', () => {
        const settings = definition.settings.validate({ pass: '1', moon: 'subtract' }, definition.settings.defaults());
        const game = definition.create({ players: players(), settings, random: () => 0.5 });
        expect(game.options).toMatchObject({ passCount: 1, moon: 'subtract' });
    });
});

describe('ダイヤのJが−10点（オムニバス）', () => {
    it('指定がなければ今までどおりで、部屋の設定でだけ入る', () => {
        expect(definition.create({ players: players(), settings: definition.settings.defaults(), random: () => 0.5 }).options.jack).toBeUndefined();
        const settings = definition.settings.validate({ jack: 'on' }, definition.settings.defaults());
        expect(definition.create({ players: players(), settings, random: () => 0.5 }).options.jack).toBe(true);
    });

    it('取った人の失点が10点減り、全取りとは別に数える', () => {
        const game = new Game(players(), { seed: 1, jack: true });
        setup(game, { hands: [['AD'], ['JD'], ['3C'], ['4C']], turn: 0, trickNo: 13, broken: true });
        game.players[1].taken = ['QS', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH', 'AH'];
        playCards(game, ['AD', 'JD', '3C', '4C']);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.added).toEqual([16, 0, 26, 26]);
        expect(end.jack).toBe(0);
    });

    it('どの強さでも終局まで進み、記録から再現できる', () => {
        for (const level of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game(players(true), { seed: 5, jack: true, team: level === PROFILES.strong });
            for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], level);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
        }
    });
});
