import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const setup = () => ({ players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'normal' }], options: { seed: 8 } });

describe('CPU 戦のコントローラー', () => {
    it('並べると対戦になり、人の番まで進む', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(setup());
        controller.scheduleCpu();
        expect(controller.send({ type: 'setup', good: [4, 5, 6, 7] })).toBe(true);
        vi.advanceTimersByTime(10000);
        expect(controller.game.phase).toBe('play');
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('通らない操作は onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(setup(), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', from: 25, to: 19 })).toBe(false);
        expect(errors).toHaveLength(1);
        controller.stop();
    });

    it('保存から同じ局面に戻る。壊れていれば読まない', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (k) => store.get(k) ?? null,
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        });
        const controller = new LocalGameController(setup());
        controller.send({ type: 'setup', good: [4, 5, 6, 7] });
        expect([...store.keys()]).toEqual(['ghost-duel.save']);
        const back = new LocalGameController(loadSavedGame());
        expect(back.getView()).toEqual(controller.getView());
        store.set('ghost-duel.save', '{"players":1}');
        expect(loadSavedGame()).toBeNull();
        controller.stop();
        back.stop();
    });
});
