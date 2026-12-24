import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { geometry, createState, applyAction, completes, gives } from '../public/js/rules.js';
import { createGameView, stateFromView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('六角の盤', () => {
    it('マスは6本の線で、内側の線は2つのマスが共有する', () => {
        for (const [size, boxes, edges] of [[3, 7, 30], [4, 19, 72], [5, 37, 132]]) {
            const g = geometry(size, 'hex');
            expect([g.boxes, g.edges, g.need]).toEqual([boxes, edges, 6]);
            expect(g.boxEdges.every(es => new Set(es).size === 6)).toBe(true);
            expect(g.edgeBoxes.every(b => b.length === 1 || b.length === 2)).toBe(true);
            expect(g.edgeBoxes.filter(b => b.length === 1)).toHaveLength(12 * (size - 1) - 6);
        }
    });

    it('5辺目で渡し、6辺目で取って続けて引く', () => {
        let state = createState({ size: 3, shape: 'hex' });
        const lines = geometry(3, 'hex').boxEdges[0];
        for (const e of lines.slice(0, 4)) state = applyAction(state, { type: 'line', e });
        expect(gives(state, lines[4])).toBeGreaterThan(0);
        state = applyAction(state, { type: 'line', e: lines[4] });
        expect(completes(state, lines[5])).toEqual([0]);
        const seat = state.current;
        state = applyAction(state, { type: 'line', e: lines[5] });
        expect([state.boxes[0], state.current, state.scores[seat]]).toEqual([seat, seat, 1]);
    });

    it('どの強さ・大きさ・ルールでも最後まで進み、記録から再現できる', () => {
        for (const [size, misere] of [[3, false], [3, true], [5, false]]) {
            const game = new Game(players, { seed: 7, size, shape: 'hex', ...(misere ? { misere } : {}) });
            const profiles = [PROFILES.strong, PROFILES.normal];
            while (!game.isOver() && runCpuStep(game, game.current, profiles[game.current]));
            expect(game.isOver()).toBe(true);
            expect(game.state.scores.reduce((x, y) => x + y)).toBe(geometry(size, 'hex').boxes);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
        }
    });

    it('部屋の設定と、ビューから作る状態', () => {
        const settings = definition.settings.validate({ shape: 'hex' }, definition.settings.defaults());
        const game = definition.create({ players, settings, random: () => 0.5 });
        expect(game.options.shape).toBe('hex');
        expect(stateFromView(createGameView(game, 0)).shape).toBe('hex');
    });
});
