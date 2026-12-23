import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const players = Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: i > 0 }));

// 人（席0）が先にあがって、まだ終わっていない局面まで進める
function humanOut() {
    for (let seed = 1; seed < 100; seed++) {
        const controller = new LocalGameController({ players, options: { seed } });
        const { game } = controller;
        while (!game.isOver() && game.players[0].hand.length > 0) runCpuStep(game, cpuActors(game)[0] ?? game.turn, PROFILES.normal);
        if (!game.isOver()) return controller;
        controller.stop();
    }
    throw new Error('局面が見つからない');
}

describe('結果まで進む', () => {
    it('人があがったあとは、終わりまで一度に進める', () => {
        const controller = humanOut();
        controller.fastForward();
        expect(controller.game.isOver()).toBe(true);
        controller.stop();
    });

    it('人に手札があるうちは、進めない', () => {
        const controller = new LocalGameController({ players, options: { seed: 1 } });
        controller.fastForward();
        expect(controller.game.commands).toEqual([]);
        controller.stop();
    });
});
