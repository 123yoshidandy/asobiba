import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        for (let step = 0; step < 900 && !game.isOver(); step++) {
            if (game.current === 0) expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
            else runCpuStep(game);
        }
        expect(game.isOver()).toBe(true);
    });
});
