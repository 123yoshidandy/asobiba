import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { replayViews } from '../public/js/review-kit.js';

describe('終局のあとの見返し', () => {
    it('保存した記録から、はじめから終局までの局面を1手ずつ作れる', () => {
        const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true, cpuLevel: 'easy' }], { seed: 3 });
        for (let step = 0; step < 500 && game.phase !== 'end'; step++) runCpuStep(game);
        expect(game.phase).toBe('end');
        const views = replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(views.map(v => v.commandCount)).toEqual(Array.from({ length: game.commands.length + 1 }, (_, i) => i));
        expect(views.at(-1).fish).toEqual(game.fish);
        expect(views.at(-1).penguins).toEqual(createGameView(game, null).penguins);
    });
});
