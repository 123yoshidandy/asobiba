import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const memoryStorage = () => {
    const data = new Map();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};
const setup = (level = 'normal') => ({ players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 3 }, level });

describe('ローカル対戦のコントローラー', () => {
    it('人が出すと、CPU が間を置いて出し、人の番で止まる', () => {
        vi.useFakeTimers();
        vi.stubGlobal('localStorage', memoryStorage());
        const controller = new LocalGameController(setup());
        const first = controller.getView();
        expect(first.you).toBe(0);
        expect(controller.send({ type: 'play', card: first.hand[0] })).toBe(true);
        expect(controller.game.turn).toBe(1);
        vi.advanceTimersByTime(10000);
        expect(controller.game.turn).toBe(0);
        expect(controller.game.commands).toHaveLength(2);
        controller.stop();
    });

    it('持っていない札や、CPU の番の操作は断り、onError で知らせる', () => {
        vi.stubGlobal('localStorage', memoryStorage());
        const errors = [];
        const controller = new LocalGameController(setup(), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'play', card: 'XX' })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        controller.stop();
    });

    it('途中の状態は保存され、続きから同じ盤面で再開できる。消すと続きはなくなる', () => {
        vi.useFakeTimers();
        vi.stubGlobal('localStorage', memoryStorage());
        const controller = new LocalGameController(setup('strong'));
        controller.send({ type: 'play', card: controller.getView().hand[0] });
        vi.advanceTimersByTime(10000);
        controller.stop();
        const saved = loadSavedGame();
        expect(saved).not.toBe(null);
        expect(saved.level).toBe('strong');
        const resumed = new LocalGameController(saved);
        expect(JSON.stringify(resumed.game.persist())).toBe(JSON.stringify(controller.game.persist()));
        resumed.stop();
        clearSavedGame();
        expect(loadSavedGame()).toBe(null);
    });
});
