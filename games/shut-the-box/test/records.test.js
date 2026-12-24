import { describe, it, expect, beforeEach } from 'vitest';
import { addRecord, loadRecords, recordedRounds, bestOf } from '../public/js/records.js';
import LocalGameController from '../public/js/game-controller.js';

// Node には localStorage がないので、小さな代わりを置く
const store = new Map();
globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); }
};

describe('記録', () => {
    beforeEach(() => store.clear());

    it('点数の低い順に10回分を残し、自己ベスト（一番低い点）の更新を知らせる', () => {
        expect(addRecord({ score: 40 }).best).toBe(true);
        expect(addRecord({ score: 60 })).toMatchObject({ best: false, rank: 2 });
        expect(addRecord({ score: 20 })).toMatchObject({ best: true, rank: 1 });
        for (let i = 0; i < 10; i++) addRecord({ score: 70 + i });
        const records = loadRecords();
        expect(records.plays).toBe(13);
        expect(records.top).toHaveLength(10);
        expect(bestOf(records)).toBe(20);
        expect(records.top.at(-1).score).toBe(76);
    });

    it('ラウンド数ごとに分け、ラウンド数のない以前の記録は残したまま、ベストの判定に使わない', () => {
        const old = { plays: 1, sum: 5, top: [{ score: 5, date: '2026-01-01', opponents: 1, level: 'normal', won: true }] };
        store.set('shut-the-box.records', JSON.stringify(old));
        expect(addRecord({ score: 90, rounds: 5 })).toMatchObject({ best: true, rank: 1, rounds: 5 });
        expect(addRecord({ score: 12, rounds: 1 }).best).toBe(true);
        expect(addRecord({ score: 95, rounds: 5 })).toMatchObject({ best: false, rank: 2 });
        expect(loadRecords()).toEqual(old);
        expect(loadRecords(3).plays).toBe(0);
        expect(bestOf(loadRecords(5))).toBe(90);
        expect(recordedRounds()).toEqual([1, 5]);
    });

    it('壊れた記録は空として読む', () => {
        store.set('shut-the-box.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, sum: 0, top: [] });
    });

    it('ゲームが終わったら1回だけ記録し、途中経過を消す', () => {
        const recorded = [];
        const controller = new LocalGameController({ players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true }], options: { seed: 3, rounds: 1 }, level: 'normal' }, { onRecord: (r) => recorded.push(r) });
        let guard = 0;
        while (!controller.game.isOver() && guard++ < 200) {
            if (controller.game.turn === controller.humanSeat) {
                controller.send(controller.game.phase === 'roll' ? { type: 'roll', dice: 2 } : { type: 'shut', tiles: controller.game.combos()[0] });
            } else {
                controller.cancelCpu();
                controller.game.applyCommand(1, controller.game.phase === 'roll' ? { type: 'roll', dice: 2 } : { type: 'shut', tiles: controller.game.combos()[0] });
            }
        }
        expect(controller.game.isOver()).toBe(true);
        controller.save();
        controller.save();
        expect(recorded).toHaveLength(1);
        expect(loadRecords(1).plays).toBe(1);
        expect(store.has('shut-the-box.save')).toBe(false);
        controller.stop();
    });
});
