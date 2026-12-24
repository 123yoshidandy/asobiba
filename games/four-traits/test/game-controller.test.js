import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const vsCpu = (firstSeat = 0) => ({ players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'normal' }], options: { firstSeat } });
const twoPlayers = () => ({ players: [{ name: 'A' }, { name: 'B' }], options: {} });

describe('CPU 戦のコントローラー', () => {
    it('渡すと、CPU が置いて渡し、人の番で止まる。待ったで自分の番まで戻す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu());
        expect(controller.send({ type: 'give', piece: 0 })).toBe(true);
        vi.advanceTimersByTime(10000);
        expect(controller.game.commands).toHaveLength(3);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.getView().step).toBe('place');
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        controller.stop();
    });

    it('後攻なら CPU が先に渡す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(1));
        controller.scheduleCpu();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands.map(c => c.command.type)).toEqual(['give']);
        expect(controller.getView().canUndo).toBe(false);
        controller.stop();
    });

    it('通らない操作は onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'place', to: 0 })).toBe(false);
        expect(errors).toHaveLength(1);
        controller.stop();
    });
});

describe('続きから', () => {
    it('操作のたびに保存し、保存から同じ局面に戻る', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (k) => store.get(k) ?? null,
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        });
        const controller = new LocalGameController(twoPlayers());
        controller.send({ type: 'give', piece: 5 });
        controller.send({ type: 'place', to: 6 });
        expect([...store.keys()]).toEqual(['four-traits.save']);
        const back = new LocalGameController(loadSavedGame());
        expect(back.game.board).toEqual(controller.game.board);
        expect(back.getView().you).toBe(controller.getView().you);
        controller.stop();
        back.stop();
    });

    it('保存が壊れていても、始められる', () => {
        vi.stubGlobal('localStorage', { getItem: () => '{"players":1}', setItem: () => {}, removeItem: () => {} });
        expect(loadSavedGame()).toBeNull();
    });
});
