import { describe, it, expect } from 'vitest';
import Game, { windOf, MAX_ROUNDS } from '../public/js/game.js';
import { fly, blastDamage, carve, SHELLS, FLOOR, COLS } from '../public/js/ballistics.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = (n = 2, seed = 3) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });

describe('地形と弾', () => {
    it('同じシードなら同じ地形で、同じ撃ち方は同じ結果になる', () => {
        const a = newGame(4);
        const b = newGame(4);
        expect(a.state).toEqual(b.state);
        expect(a.state.heights).toHaveLength(COLS);
        const s = a.state;
        expect(fly(s.heights, s.tanks, a.current, 50, 70, a.wind)).toEqual(fly(s.heights, s.tanks, a.current, 50, 70, a.wind));
    });

    it('当たった所は削れ、底より下には削れない', () => {
        const flat = Array(COLS).fill(100);
        const after = carve(flat, { x: 500, y: 100 }, 40);
        expect(after[125]).toBe(60);
        expect(after[0]).toBe(100);
        expect(Math.min(...carve(Array(COLS).fill(30), { x: 500, y: 30 }, 68))).toBe(FLOOR);
    });

    it('直撃は満点で、離れると傷は減る', () => {
        const tank = { x: 500, y: 100, hp: 100 };
        expect(blastDamage(tank, { x: 500, y: 108 }, SHELLS.normal)).toBe(SHELLS.normal.damage);
        const near = blastDamage(tank, { x: 540, y: 108 }, SHELLS.normal);
        expect(near).toBeGreaterThan(0);
        expect(near).toBeLessThan(SHELLS.normal.damage);
        expect(blastDamage(tank, { x: 600, y: 108 }, SHELLS.normal)).toBe(0);
    });
});

describe('進行', () => {
    it('範囲の外の角度・力と、使い切った大玉は断り、状態を変えない', () => {
        const game = newGame();
        const seat = game.current;
        const before = JSON.stringify(game.state);
        for (const command of [
            { type: 'fire', angle: 4, power: 50 }, { type: 'fire', angle: 90, power: 101 },
            { type: 'fire', angle: 90.5, power: 50 }, { type: 'fire', angle: 90, power: 50, weapon: 'x' }
        ]) expect(game.applyCommand(seat, command)).toBe(false);
        expect(JSON.stringify(game.state)).toBe(before);
        game.state.tanks[seat].big = 0;
        expect(game.applyCommand(seat, { type: 'fire', angle: 90, power: 50, weapon: 'big' })).toBe(false);
    });

    it('撃ち合いが決まらなくても、決まった回数で終わる', () => {
        const game = newGame(4);
        let shots = 0;
        while (!game.isOver() && shots < MAX_ROUNDS * 4) {
            expect(game.applyCommand(game.current, { type: 'fire', angle: 175, power: 100 })).toBe(true);
            shots++;
        }
        expect(game.isOver()).toBe(true);
        expect(game.state.result.winners.length).toBeGreaterThan(0);
    });

    it('CPU どうしの対局は終わり、記録から同じ状態になる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = playMatch({ levels: [level, level, level], seed: 11 });
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).state).toEqual(game.state);
        }
    });

    it('ビューにシードは入らず、CPU は先の回の風を使わない', () => {
        const game = newGame();
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
        expect(createGameView(game, 0).wind).toBe(windOf(game.seed, 1));
        const command = chooseCpuCommand(game, game.current, PROFILES.strong);
        expect(command.type).toBe('fire');
        expect(chooseCpuCommand(game, game.current, PROFILES.strong)).toEqual(command);
    });
});
