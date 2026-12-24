import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { score, isLeading, legalPlays } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

// 色（0=赤〜6=紫）と数字から札にする
const c = (color, n) => color * 7 + n - 1;

describe('にじの首位とりのルール', () => {
    it('同じ数字なら赤に近いほうが強い', () => {
        expect(score([c(0, 7)], 0)).toBeGreaterThan(score([c(6, 7)], 0));
        expect(score([c(6, 7)], 0)).toBeGreaterThan(score([c(0, 6)], 0));
    });

    it('各色の決まりは、枚数が多いほうが勝つ', () => {
        const run = [c(0, 3), c(1, 4), c(2, 5)];
        expect(isLeading([run, [c(0, 7), c(1, 7)]], 0, 5)).toBe(true);
        expect(isLeading([run, [c(0, 7), c(1, 7)]], 1, 1)).toBe(true);
        expect(isLeading([run, [c(3, 1), c(3, 2), c(3, 6)]], 1, 2)).toBe(true);
        expect(isLeading([[c(0, 2), c(0, 4)], [c(1, 7)]], 0, 3)).toBe(true);
        expect(isLeading([[c(0, 1), c(0, 2)], [c(1, 7)]], 0, 6)).toBe(true);
    });

    it('数える札がなければ首位になれない', () => {
        expect(isLeading([[c(0, 7)], null], 0, 6)).toBe(false);
    });

    it('首位にならない手は断る。打てる手はすべて通る', () => {
        const game = makeGame(3, 3);
        const seat = game.turn;
        const plays = legalPlays(game.players[seat].hand, game.palettes(), seat, game.canvas);
        for (const play of plays) {
            const copy = Game.replay(game.persist().players, game.options, []);
            expect(copy.applyCommand(seat, { type: 'play', ...play }), copy.lastError).toBe(true);
        }
        expect(game.applyCommand(seat, { type: 'play', palette: null, canvas: null })).toBe(false);
    });

    it('相手の手札と山札は、ビューに入らない', () => {
        const game = makeGame(5, 3);
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players.every(p => p.hand === undefined)).toBe(true);
        expect(view.deck).toBeUndefined();
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('3勝先取も最後まで進み、記録から再現できる', () => {
        const game = makeGame(4, 4, { wins: '3' });
        while (!game.isOver()) runCpuStep(game, game.actors()[0], PROFILES.normal);
        expect(game.players[game.winners[0]].wins).toBe(3);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.logs).toEqual(game.logs);
    });
});
