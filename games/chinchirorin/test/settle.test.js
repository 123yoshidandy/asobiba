import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const store = new Map();
const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); }
};

describe('精算の進み方', () => {
    beforeEach(() => {
        store.clear();
        vi.stubGlobal('localStorage', storage);
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    // 席0（CPU）が親の回を、精算まで進める
    const toSettled = (players) => {
        const controller = new LocalGameController({ players, options: { seed: 3, rounds: 3 }, level: 'normal' });
        const { game } = controller;
        for (let i = 0; i < 200 && game.phase !== 'settled'; i++) runCpuStep(game, game.actors()[0], PROFILES.normal);
        expect(game.phase).toBe('settled');
        expect(game.players[game.parent].isCPU).toBe(true);
        return controller;
    };

    it('人がいる対戦は、CPU が親でも押すまで待ち、押せば進む', async () => {
        const controller = toSettled([{ name: 'ハンス', isCPU: true }, { name: 'あなた' }]);
        controller.scheduleCpu();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(controller.game.phase).toBe('settled');
        expect(controller.advance()).toBe(true);
        expect(controller.game.phase).not.toBe('settled');
        controller.stop();
    });

    it('人がいない対戦は、自動で進む', async () => {
        const controller = toSettled([{ name: 'ハンス', isCPU: true }, { name: 'グレーテ', isCPU: true }]);
        const round = controller.game.round;
        controller.scheduleCpu();
        await vi.advanceTimersByTimeAsync(4000);
        expect(controller.game.round > round || controller.game.isOver()).toBe(true);
        controller.stop();
    });
});
