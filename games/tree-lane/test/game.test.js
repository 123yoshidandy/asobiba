import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { bestPaths, scoringRights, openSlots, pathPoints } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const c = (species, n) => species * 8 + n - 1;

describe('アーボレータムのルール', () => {
    it('道は数字が増える順。同じ木4枚以上・1始まり・8終わりは加点', () => {
        expect(pathPoints([c(0, 1), c(1, 3), c(0, 5)])).toBe(4);
        expect(pathPoints([c(0, 1), c(0, 3), c(0, 5), c(0, 8)])).toBe(11);
        const garden = [{ card: c(0, 2), x: 0, y: 0 }, { card: c(1, 4), x: 1, y: 0 }, { card: c(0, 6), x: 1, y: 1 }, { card: c(0, 3), x: 5, y: 5 }];
        expect(bestPaths(garden, 6)[0].points).toBe(3);
        expect(bestPaths(garden, 6)[1].points).toBe(0);
    });

    it('手札の合計が大きい人だけが点にできる。相手の1があると8は0', () => {
        const rights = scoringRights([[c(0, 8), c(1, 2)], [c(0, 1), c(0, 2)]], 3);
        expect(rights[0]).toEqual([false, true, true]);
        expect(rights[1]).toEqual([true, false, true]);
    });

    it('2枚目からは隣にだけ植えられる', () => {
        expect(openSlots([])).toEqual([{ x: 0, y: 0 }]);
        expect(openSlots([{ card: 0, x: 0, y: 0 }])).toHaveLength(4);
    });

    it('2枚引き、1枚植えて、1枚捨てる。山札の中身はビューと記録に入らない', () => {
        const game = makeGame(2, 2);
        const seat = game.turn;
        for (let i = 0; i < 4; i++) expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
        expect(game.turn).toBe(1 - seat);
        expect(game.players[seat].hand).toHaveLength(7);
        const view = createGameView(game, 1 - seat);
        expect(typeof view.deck).toBe('number');
        expect(view.players.every(p => p.hand === undefined)).toBe(true);
        expect(createGameView(game, null).hand).toEqual([]);
        expect(game.logs.filter(t => t.includes('山札')).every(t => t.endsWith('山札から引いた'))).toBe(true);
    });

    it('山札がなくなった番で終わる。記録から再現できる', () => {
        const game = makeGame(4, 3);
        while (!game.isOver()) runCpuStep(game, game.actors()[0], PROFILES.normal);
        expect(game.deck).toHaveLength(0);
        expect(game.winners.length).toBeGreaterThan(0);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.logs).toEqual(game.logs);
    });
});
