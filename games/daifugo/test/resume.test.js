import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { describe, it, expect } from 'vitest';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition });

describe('あがったあとに結果まで進む', () => {
    it('そのラウンドが終わるまで CPU が進め、記録から同じ順位の履歴を作り直せる', () => {
        const players = [{ name: 'あなた', isCPU: false }, ...[1, 2, 3].map(i => ({ name: `CPU${i}`, isCPU: true }))];
        const controller = new LocalGameController({ players, options: { seed: 1, rounds: 3 }, level: 'normal' });
        controller.stop();
        controller.scheduleCpu = () => {};
        for (let i = 0; i < 2000 && controller.game.phase !== 'end'; i++) {
            const { game } = controller;
            const round = game.round;
            if (game.phase === 'play' && game.players[0].out) {
                controller.fastForward();
                expect(controller.game.round > round || controller.game.phase === 'end').toBe(true);
            } else runCpuStep(game, cpuActors(game)[0] ?? 0, PROFILES.normal);
        }
        const view = controller.getView();
        expect(view.history).toHaveLength(3);
        expect(view.history.reduce((sum, h) => sum + h.added[0], 0)).toBe(view.players[0].score);
        const loaded = new LocalGameController({ ...controller.game.persist(), level: 'normal' });
        loaded.stop();
        expect(loaded.getView().history).toEqual(view.history);
    });
});
