import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { FLEET } from '../public/js/rules.js';

const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));
const started = (options = { seed: 3, salvo: true }) => {
    const g = new Game([{ name: 'あお' }, { name: 'あか' }], options);
    g.applyCommand(0, { type: 'place', ships: ROWS });
    g.applyCommand(1, { type: 'place', ships: ROWS });
    return g;
};
const row = (y, n) => Array.from({ length: n }, (_, x) => ({ x, y }));

describe('一斉射撃', () => {
    it('沈んでいない艦の数だけ、まとめて撃つ。結果は弾ごとに知らされ、手番が移る', () => {
        const g = started();
        const seat = g.current;
        expect(g.applyCommand(seat, { type: 'fire', x: 0, y: 0 })).toBe(false);
        expect(g.applyCommand(seat, { type: 'salvo', cells: row(0, 4) })).toBe(false);
        expect(g.applyCommand(seat, { type: 'salvo', cells: [...row(0, 4), { x: 0, y: 0 }] })).toBe(false);
        expect(g.commands.length).toBe(2);
        expect(g.applyCommand(seat, { type: 'salvo', cells: row(0, 5) }), g.lastError).toBe(true);
        expect(g.events.filter(e => e.type === 'fire').map(e => e.result)).toEqual(['hit', 'hit', 'hit', 'hit', 'sunk']);
        expect(g.current).toBe(1 - seat);
        // 1隻沈んだ側は、次の番に4発
        expect(g.legalActions()[0].cells.length).toBe(4);
    });

    it('記録から再現できる。salvo のない古い保存は1発ずつ', () => {
        const g = started();
        g.applyCommand(g.current, { type: 'salvo', cells: row(7, 5) });
        const saved = JSON.parse(JSON.stringify(g.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(g.state);
        const old = started({ seed: 3, chain: false });
        expect(old.applyCommand(old.current, { type: 'fire', x: 0, y: 0 })).toBe(true);
        expect(old.applyCommand(old.current, { type: 'salvo', cells: row(1, 5) })).toBe(false);
    });

    it('CPU 同士で、どの強さも最後まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const g = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 9, salvo: true });
            for (let i = 0; i < 200 && !g.isOver(); i++) expect(runCpuStep(g, PROFILES[level])).toBe(true);
            expect(g.isOver()).toBe(true);
        }
    });

    it('CPU の撃つマスは重ならない。ビューに相手の艦の位置は入らない', () => {
        const g = started();
        const command = chooseCpuCommand(g, g.current, PROFILES.strong);
        expect(new Set(command.cells.map(c => `${c.x},${c.y}`)).size).toBe(5);
        const view = createGameView(g, 0);
        expect(view.theirs.fleet).toBe(null);
        expect(view.options.salvo).toBe(true);
    });
});
