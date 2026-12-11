import { describe, it, expect, beforeEach } from 'vitest';
import { addRecord, loadRecords, bestOf } from '../public/js/records.js';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';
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

    it('勝ったときの手番数の少ない順に10回分を残し、遊んだ回数・勝った回数を数え、最少の更新を知らせる', () => {
        expect(addRecord({ turns: 14, won: true }).best).toBe(true);
        expect(addRecord({ turns: 20, won: true })).toMatchObject({ best: false, rank: 2 });
        expect(addRecord({ turns: 9, won: true })).toMatchObject({ best: true, rank: 1 });
        expect(addRecord({ turns: 30, won: false })).toMatchObject({ best: false, rank: null });
        for (let i = 0; i < 10; i++) addRecord({ turns: 15 + i, won: true });
        const records = loadRecords();
        expect(records.plays).toBe(14);
        expect(records.wins).toBe(13);
        expect(records.top).toHaveLength(10);
        expect(bestOf(records)).toBe(9);
    });

    it('壊れた記録は空として読む。勝ち数のない古い記録も読める', () => {
        store.set('snakes-and-ladders.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, wins: 0, top: [] });
        store.set('snakes-and-ladders.records', JSON.stringify({ plays: 3, top: [{ turns: 12 }, { turns: 'x' }] }));
        expect(loadRecords()).toEqual({ plays: 3, wins: 0, top: [{ turns: 12 }] });
    });
});

describe('ローカルのゲーム', () => {
    beforeEach(() => store.clear());
    const setup = () => ({ players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 12, board: 'small' }, level: 'normal' });

    it('操作のたびに保存し、記録から続きを再現できる。終わると保存を消し、結果を記録に足す（二重には数えない）', () => {
        const recorded = [];
        const controller = new LocalGameController(setup(), { onRecord: (r) => recorded.push(r) });
        expect(loadSavedGame()).not.toBe(null);
        let steps = 0;
        while (!controller.game.isOver() && steps++ < 2000) {
            if (controller.game.turn === controller.humanSeat) {
                controller.send(controller.game.players[controller.humanSeat].tickets > 0 && steps % 4 === 0 ? { type: 'pick', value: 3 } : { type: 'roll' });
            } else {
                runCpuStep(controller.game, 1, PROFILES.normal);
                controller.save();
            }
            if (steps === 6) {
                const resumed = new LocalGameController(loadSavedGame(), {});
                expect(JSON.stringify(resumed.game.persist())).toBe(JSON.stringify(controller.game.persist()));
            }
        }
        expect(controller.game.isOver()).toBe(true);
        expect(loadSavedGame()).toBe(null);
        expect(recorded).toHaveLength(1);
        expect(loadRecords().plays).toBe(1);
        controller.save();
        expect(loadRecords().plays).toBe(1);
        clearSavedGame();
    });

    it('断られた操作は onError に知らせ、状態を変えない', () => {
        const errors = [];
        const controller = new LocalGameController(setup(), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'pick', value: 9 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.getView().you).toBe(0);
        expect(controller.hint()).toEqual({ type: 'roll' });
        expect(loadSavedGame().options).toMatchObject({ board: 'small', tickets: 2 });
        controller.stop();
    });
});
