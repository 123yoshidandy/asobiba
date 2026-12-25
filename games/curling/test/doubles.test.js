import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { applyProtect, runThrow } from '../public/js/physics.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const humans = [{ name: 'a' }, { name: 'b' }];
const make = () => new Game(humans, { seed: 3, mode: 'doubles' });

describe('ミックスダブルス', () => {
    it('後攻が置き石の形を選んでから、先攻が投げる。パワープレーは1回', () => {
        const game = make();
        expect(game.choosing).toBe(true);
        expect(game.current).toBe(game.hammer);
        expect(game.applyCommand(game.current, { type: 'throw', aim: 0, power: 0.5, curl: 'in' })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'setup', power: 'up' })).toBe(false);
        const hammer = game.hammer;
        expect(game.applyCommand(hammer, { type: 'setup', power: 'left' })).toBe(true);
        expect(game.state.stones).toHaveLength(2);
        expect(game.state.powerPlays[hammer]).toBe(false);
        expect(game.current).toBe(game.first);
        expect(game.stonesLeft(game.current)).toBe(3);
    });

    it('得点なしのエンドのあとは、ふつうと違って先攻と後攻が入れ替わる', () => {
        const game = make();
        const first = game.first;
        game.state.choosing = false;
        game.state.stones = [];
        game.finishEnd();
        expect(game.state.scores).toEqual([[0, 0]]);
        expect(game.first).toBe(1 - first);
    });

    it('最初の3投で石を外へ出すと、元に戻る', () => {
        const before = [{ id: 1, seat: 1, x: 2.375, y: 11 }];
        const raw = runThrow(before, { aim: 0, power: 1, curl: 'in', sweeps: [] }, 0, 2);
        const result = applyProtect(before, raw, 0, 2);
        expect(raw.outs.some(o => o.id === 1)).toBe(true);
        expect(result.stones).toEqual(before);
        expect(result.outs).toEqual([{ id: 2, seat: 0, reason: 'protect' }]);
    });

    it('CPU どうしが最後まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'strong']) {
            const game = new Game(humans.map(p => ({ ...p, isCPU: true })), { seed: 3, mode: 'doubles' });
            for (let i = 0; i < 80 && !game.isOver(); i++) expect(runCpuStep(game, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).state).toEqual(game.state);
        }
    });

    it('ふつうの対局の記録とビューは、前のまま', () => {
        const game = new Game(humans, { seed: 3 });
        expect(game.persist().options).toEqual({ seed: 3 });
        expect(createGameView(game, 0).mode).toBeUndefined();
        expect(createGameView(make(), 0).choosing).toBe(true);
    });
});
