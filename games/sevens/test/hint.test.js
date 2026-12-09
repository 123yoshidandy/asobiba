import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, cpuActors, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント', () => {
    it('手番の人に、受け付けられる手を返す。状態は変えない', () => {
        for (const options of [{}, { joker: true, tunnel: true }]) {
            const game = makeGame(31, options);
            game.players.forEach(p => { p.isCPU = true; });
            for (let i = 0; i < 12 && !game.isOver(); i++) {
                const seat = game.turn;
                const before = JSON.stringify(game.persist());
                const command = suggest(game, seat);
                expect(JSON.stringify(game.persist())).toBe(before);
                expect(command).not.toBe(null);
                expect(game.applyCommand(seat, command)).toBe(true);
            }
        }
    });

    it('手番でない人・終わったゲームには返さない', () => {
        const game = makeGame(32);
        const other = (game.turn + 1) % 4;
        expect(suggest(game, other)).toBe(null);
        expect(suggestFromView(createGameView(game, other))).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）', () => {
        const game = makeGame(33);
        const seat = game.turn;
        expect(suggestFromView(createGameView(game, seat))).toEqual(suggest(game, seat));
    });
});
