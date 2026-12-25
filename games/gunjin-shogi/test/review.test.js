import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { replayViews } from '../public/js/review-kit.js';

describe('終局のあとの見返し', () => {
    it('保存した記録から、はじめから終局までの局面を1手ずつ作れる', () => {
        const players = [{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true, cpuLevel: 'easy' }];
        const game = new Game(players, { seed: 3 });
        for (let step = 0; step < 2000 && !game.isOver(); step++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const views = replayViews(Game, game.persist(), g => createGameView(g, null));
        const last = views.at(-1);
        expect(last.ply).toBe(game.ply);
        expect(new Set(views.map(v => v.ply)).size).toBe(game.ply + 1);
        expect(last.board).toEqual(game.board);
        // 終局の局面では、すべての駒の種類が開いている（見返しは、この種類で過去の局面を描く）
        expect(last.pieces.every(p => p.type !== null)).toBe(true);
    });
});
