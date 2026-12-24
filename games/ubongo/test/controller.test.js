// 進行役の「続きから」。対局が state（オプションと操作の記録）なので、共通の検査を使わずに確かめる
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createMemoryStorage } from 'test-kit/resume.js';
import LocalGameController from '../public/js/game-controller.js';
import { pickerOf, reachableRows } from '../public/js/game.js';

const setup = () => ({ options: { players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true }], seed: 1, rounds: 2 } });

describe('続きから', () => {
    let storage;
    beforeEach(() => {
        storage = createMemoryStorage();
        vi.stubGlobal('localStorage', storage);
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    // 人は解かずに時間切れを待ち、宝石を取る番だけ打つ
    const play = async (controller, until) => {
        for (let i = 0; i < 100 && !until(controller.state); i++) {
            if (pickerOf(controller.state) === 0) controller.send({ type: 'pick', row: reachableRows(controller.state)[0] });
            await vi.advanceTimersByTimeAsync(5000);
        }
        expect(until(controller.state)).toBe(true);
    };

    it('保存した記録から再開でき、決着すると消える', async () => {
        const controller = new LocalGameController(setup());
        await play(controller, state => state.round > 0 && state.phase === 'play');
        controller.stop();
        const saved = LocalGameController.loadSaved();
        const resumed = new LocalGameController(JSON.parse(JSON.stringify(saved)));
        expect(resumed.commands).toEqual(controller.commands);
        expect(resumed.state.round).toBe(controller.state.round);
        await play(resumed, state => state.phase === 'end');
        expect(LocalGameController.loadSaved()).toBeNull();
        resumed.stop();
    });

    it('壊れた保存は「続きから」に出さない', () => {
        storage.setItem('ubongo.save', '{');
        expect(LocalGameController.loadSaved()).toBeNull();
        storage.setItem('ubongo.save', '{"options":{},"commands":{}}');
        expect(LocalGameController.loadSaved()).toBeNull();
    });
});
