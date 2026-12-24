import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { geometry, createState, applyAction, completes, gives } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('三角の盤', () => {
    it('三角は3辺で、内側の線は2つの三角が共有する', () => {
        for (const size of [3, 4, 5]) {
            const g = geometry(size, 'triangle');
            const n = size + 1;
            expect([g.boxes, g.edges, g.need]).toEqual([n * n, 3 * n * (n + 1) / 2, 3]);
            expect(g.boxEdges.every(es => new Set(es).size === 3)).toBe(true);
            // 外周の線は 3n 本で1つの三角、ほかは2つ
            expect(g.edgeBoxes.filter(b => b.length === 1)).toHaveLength(3 * n);
            expect(g.edgeBoxes.every(b => b.length === 1 || b.length === 2)).toBe(true);
        }
    });

    it('2辺引くと渡し、3辺目で取って続けて引く', () => {
        let state = createState({ size: 3, shape: 'triangle' });
        const [a, b, c] = geometry(3, 'triangle').boxEdges[0];
        state = applyAction(state, { type: 'line', e: a });
        expect(gives(state, b)).toBeGreaterThan(0);
        state = applyAction(state, { type: 'line', e: b });
        expect(completes(state, c)).toEqual([0]);
        const seat = state.current;
        state = applyAction(state, { type: 'line', e: c });
        expect([state.boxes[0], state.current, state.scores[seat]]).toEqual([seat, seat, 1]);
    });

    it('どの強さ・大きさ・ルールでも最後まで進み、記録から再現できる', () => {
        for (const [size, misere] of [[3, false], [3, true], [5, false]]) {
            const game = new Game(players, { seed: 7, size, shape: 'triangle', ...(misere ? { misere } : {}) });
            const profiles = [PROFILES.strong, PROFILES.normal];
            while (!game.isOver() && runCpuStep(game, game.current, profiles[game.current]));
            expect(game.isOver()).toBe(true);
            expect(game.state.scores.reduce((x, y) => x + y)).toBe((size + 1) ** 2);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
        }
    });

    it('形の指定がない保存は四角。部屋の設定', () => {
        expect(createGameView(new Game(players, { seed: 1 }), 0).shape).toBe('square');
        expect(new Game(players, { seed: 1 }).options.shape).toBeUndefined();
        const settings = definition.settings.validate({ shape: 'triangle' }, definition.settings.defaults());
        expect(settings.shape).toBe('triangle');
        expect(definition.create({ players, settings, random: () => 0.5 }).state.shape).toBe('triangle');
        expect(definition.create({ players, settings: definition.settings.defaults(), random: () => 0.5 }).options.shape).toBeUndefined();
    });
});
