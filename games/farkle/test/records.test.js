import { describe, it, expect, beforeEach } from 'vitest';
import { addRecord, loadRecords, bestOf } from '../public/js/records.js';
import LocalGameController from '../public/js/game-controller.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

// Node には localStorage がないので、小さな代わりを置く
const store = new Map();
globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); }
};

describe('記録', () => {
    beforeEach(() => store.clear());

    it('点数の高い順に10回分を残し、勝った回数を数え、自己ベストの更新を知らせる', () => {
        expect(addRecord({ score: 9000, won: true }).best).toBe(true);
        expect(addRecord({ score: 8000 })).toMatchObject({ best: false, rank: 2 });
        expect(addRecord({ score: 10500, won: true })).toMatchObject({ best: true, rank: 1 });
        for (let i = 0; i < 10; i++) addRecord({ score: 5000 + i });
        const records = loadRecords();
        expect(records.plays).toBe(13);
        expect(records.wins).toBe(2);
        expect(records.top).toHaveLength(10);
        expect(bestOf(records)).toBe(10500);
    });

    it('壊れた記録は空として読む。勝ち数のない古い記録も読める', () => {
        store.set('farkle.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, sum: 0, wins: 0, top: [] });
        store.set('farkle.records', JSON.stringify({ plays: 2, sum: 100, top: [{ score: 60 }] }));
        expect(loadRecords()).toMatchObject({ plays: 2, wins: 0 });
    });

    it('ゲームが終わったら1回だけ記録し、途中経過を消す。途中の保存から続けられる', () => {
        const recorded = [];
        const setup = { players: [{ name: 'あなた' }, { name: 'ハンス', isCPU: true }], options: { seed: 3, target: 500 }, level: 'normal' };
        const controller = new LocalGameController(setup, { onRecord: (r) => recorded.push(r) });
        controller.send({ type: 'roll' });
        const saved = JSON.parse(store.get('farkle.save'));
        expect(saved.commands).toHaveLength(1);
        expect(new LocalGameController(saved).game.dice).toEqual(controller.game.dice);
        // 人の席も CPU のロジックで最後まで進める
        let steps = 0;
        while (!controller.game.isOver() && steps++ < 5000) {
            const game = controller.game;
            runCpuStep(game, game.turn, PROFILES.normal);
        }
        controller.save();
        controller.save();
        expect(recorded).toHaveLength(1);
        expect(loadRecords().plays).toBe(1);
        expect(store.has('farkle.save')).toBe(false);
        controller.stop();
    });
});
