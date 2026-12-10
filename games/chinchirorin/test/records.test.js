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
        expect(addRecord({ score: 1200, won: true }).best).toBe(true);
        expect(addRecord({ score: 800 })).toMatchObject({ best: false, rank: 2 });
        expect(addRecord({ score: 2100, won: true })).toMatchObject({ best: true, rank: 1 });
        for (let i = 0; i < 10; i++) addRecord({ score: 500 + i });
        const records = loadRecords();
        expect(records.plays).toBe(13);
        expect(records.wins).toBe(2);
        expect(records.top).toHaveLength(10);
        expect(bestOf(records)).toBe(2100);
    });

    it('壊れた記録は空として読む。勝ち数のない古い記録も読める', () => {
        store.set('chinchirorin.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, sum: 0, wins: 0, top: [] });
        store.set('chinchirorin.records', JSON.stringify({ plays: 2, sum: 100, top: [{ score: 60 }] }));
        expect(loadRecords()).toMatchObject({ plays: 2, wins: 0 });
    });

    it('ゲームが終わったら1回だけ記録し、途中経過を消す。途中の保存から続けられる', () => {
        const recorded = [];
        const setup = { players: [{ name: 'ハンス', isCPU: true }, { name: 'あなた' }], options: { seed: 3, rounds: 3 }, level: 'normal' };
        const controller = new LocalGameController(setup, { onRecord: (r) => recorded.push(r) });
        controller.send({ type: 'bet', amount: 50 }); // 席0（CPU）が親。席1（あなた）が賭ける
        const saved = JSON.parse(store.get('chinchirorin.save'));
        expect(saved.commands.length).toBeGreaterThan(0);
        expect(new LocalGameController(saved).game.phase).toBe(controller.game.phase);
        // 人の席も CPU のロジックで最後まで進める
        let steps = 0;
        while (!controller.game.isOver() && steps++ < 5000) {
            const game = controller.game;
            runCpuStep(game, game.actors()[0], PROFILES.normal);
        }
        controller.save();
        controller.save();
        expect(recorded).toHaveLength(1);
        expect(loadRecords().plays).toBe(1);
        expect(store.has('chinchirorin.save')).toBe(false);
        controller.stop();
    });
});
