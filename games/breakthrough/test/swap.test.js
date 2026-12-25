import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest, chooseMove, shouldSwap, FAIR_FIRST, SWAP_FIRST } from '../public/js/cpu-player.js';
import { VIOLET, ORANGE } from '../public/js/rules.js';

const players = (cpu = [false, false], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));
const make = (options = {}, cpu, level) => new Game(players(cpu, level), { swap: true, ...options });
const first = (game, from, to) => game.applyCommand(game.current, { type: 'move', from, to });

describe('先後の入れ替え', () => {
    it('先手の1手目のあとだけ、後手が選べる。色が入れ替わり、次は元の先手が打つ', () => {
        const game = make();
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        const m = game.moves()[0];
        expect(first(game, m.from, m.to)).toBe(true);
        expect(game.canSwap()).toBe(true);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect([game.orangeSeat, game.current, game.ply]).toEqual([1, 0, 1]);
        expect([game.seatColor(0), game.seatColor(1)]).toEqual([VIOLET, ORANGE]);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
    });

    it('設定のない対局では断り、ビューにも項目が出ない', () => {
        const game = new Game(players());
        const m = game.moves()[0];
        first(game, m.from, m.to);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(false);
        expect('canSwap' in createGameView(game, 1)).toBe(false);
    });

    it('記録から再現できる', () => {
        const game = make({ size: 6, knight: true });
        const m = game.moves()[0];
        first(game, m.from, m.to);
        game.applyCommand(1, { type: 'swap' });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect([again.orangeSeat, again.current, again.swapped, again.board]).toEqual([1, 0, true, game.board]);
    });

    it('6×6 の桂馬跳び：CPU の1手目は五分に近い手。はっきり有利な1手は入れ替える', () => {
        ['normal', 'strong'].forEach(level => {
            const game = make({ size: 6, knight: true }, [true, true], level);
            const move = chooseMove(createGameView(game, 0), level);
            const fair = FAIR_FIRST.flatMap(([f, t]) => [[f, t], [f - (f % 6) + 5 - (f % 6), t - (t % 6) + 5 - (t % 6)]]);
            expect(fair).toContainEqual([move.from, move.to]);
        });
        SWAP_FIRST.forEach(([from, to]) => {
            const game = make({ size: 6, knight: true });
            expect(first(game, from, to)).toBe(true);
            expect(shouldSwap(createGameView(game, 1), 'strong')).toBe(true);
            expect(suggest(game, 1)).toEqual({ type: 'swap' });
        });
        FAIR_FIRST.forEach(([from, to]) => {
            const game = make({ size: 6, knight: true });
            expect(first(game, from, to)).toBe(true);
            expect(shouldSwap(createGameView(game, 1), 'normal')).toBe(false);
        });
    });

    it('CPU どうしの対局が、どの強さでも終わる', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = make({ size: 6, knight: true }, [true, true], level);
            let steps = 0;
            while (!game.isOver() && steps++ < 200) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), level).toBe(true);
        });
    });

    it('部屋の設定：on のときだけ入れ替えあり。古い部屋はなし', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(create({ swap: 'on' }).swapEnabled).toBe(true);
        expect(create({ swap: 'off' }).swapEnabled).toBe(false);
        expect(create({}).swapEnabled).toBe(false);
    });
});
