import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { replayViews } from '../public/js/review-kit.js';

describe('終局のあとの見返し', () => {
    it('保存した記録から、はじめから終局までの局面を1手ずつ作れる', () => {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 3, pieces: 4 });
        for (let step = 0; step < 2000 && !game.isOver(); step++) runCpuStep(game, PROFILES.normal, game.current);
        expect(game.isOver()).toBe(true);
        const views = replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(views.at(-1).players).toEqual(createGameView(game, null).players);
        const counts = views.map(v => v.commandCount);
        expect(counts).toEqual(Array.from({ length: game.commands.length + 1 }, (_, i) => i));
    });
});
