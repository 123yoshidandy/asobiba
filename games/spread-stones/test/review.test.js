import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { replayViews } from '../public/js/review-kit.js';

describe('終局のあとの見返し', () => {
    it('保存した記録から、はじめから終局までの局面を1手ずつ作れる', () => {
        const players = [{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true, cpuLevel: 'easy' }];
        const game = new Game(players, { seed: 3 });
        for (let step = 0; step < 500 && !game.isOver(); step++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const views = replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(views.map(v => v.ply)).toEqual(Array.from({ length: game.ply + 1 }, (_, i) => i));
        expect({ ...views.at(-1), events: [], logs: [], logCount: 0 }).toEqual({ ...createGameView(game, null), events: [], logs: [], logCount: 0 });
    });
});
