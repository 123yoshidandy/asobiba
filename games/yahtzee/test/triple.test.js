import { describe, it, expect } from 'vitest';
import Game, { totalsOf, emptyScores } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, setDice, snapshot } from './helpers.js';

describe('3列', () => {
    it('列の点は倍になり、ヤッツィーボーナスは倍にしない', () => {
        const sheets = [1, 2, 3].map(() => ({ ...emptyScores(), chance: 10 }));
        expect(totalsOf({ scores: sheets[0], sheets, yahtzeeBonus: 1 }).total).toBe(10 + 20 + 30 + 100);
    });

    it('記入には列が要る。同じ欄を列ごとに書ける', () => {
        const game = new Game(players(1), { seed: 1, triple: true });
        setDice(game, [2, 2, 2, 3, 3]);
        expect(game.applyCommand(0, { type: 'score', category: 'chance' })).toBe(false);
        expect(game.applyCommand(0, { type: 'score', category: 'chance', column: 3 })).toBe(false);
        expect(game.applyCommand(0, { type: 'score', category: 'chance', column: 2 }), game.lastError).toBe(true);
        setDice(game, [2, 2, 2, 3, 3]);
        expect(game.applyCommand(0, { type: 'score', category: 'chance', column: 0 }), game.lastError).toBe(true);
        expect(createGameView(game, 0).players[0].totals.total).toBe(12 * 3 + 12);
        expect(game.rounds).toBe(39);
    });

    it('CPU 同士で39回を最後まで進め、記録から同じ状態になる。古い保存は1列', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(2, true), { seed: 7, triple: true });
            for (let i = 0; i < 1000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES[level]);
            expect(game.isOver()).toBe(true);
            expect(game.players.every(p => p.sheets.every(s => Object.values(s).every(v => v !== null)))).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
        expect(new Game(players(1), { seed: 7 }).columns).toBe(1);
    });

    it('部屋の設定で3列になる。設定のない古い部屋は1列', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', triple: false, inOrder: false, handoff: false, maxi: false });
        expect(definition.settings.validate({ triple: true }, { level: 'easy' })).toEqual({ level: 'easy', triple: true, inOrder: false, handoff: false, maxi: false });
        expect(definition.settings.validate({ level: 'strong' }, { level: 'easy' })).toEqual({ level: 'strong', triple: false, inOrder: false, handoff: false, maxi: false });
        const game = definition.create({ players: players(2), random: () => 0.5, settings: { level: 'easy', triple: true } });
        expect(game.columns).toBe(3);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).columns).toBe(3);
    });
});
