import { describe, it, expect, beforeEach } from 'vitest';
import { addRecord, loadRecords, bestOf } from '../public/js/records.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';

// Node には localStorage がないので、小さな代わりを置く
const store = new Map();
globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); }
};

describe('記録', () => {
    beforeEach(() => store.clear());

    it('勝ったときの玉の数の少ない順に、形ごとに10回分を残し、回数・勝ち数を数え、形ごとの最少の更新を知らせる', () => {
        expect(addRecord({ balls: 40, mode: 'line', won: true }).best).toBe(true);
        expect(addRecord({ balls: 50, mode: 'line', won: true })).toMatchObject({ best: false, rank: 2 });
        expect(addRecord({ balls: 30, mode: 'line', won: true })).toMatchObject({ best: true, rank: 1 });
        expect(addRecord({ balls: 60, mode: 'corners', won: true }).best).toBe(true);   // 形が違えば別
        expect(addRecord({ balls: 70, won: false })).toMatchObject({ best: false, rank: null });
        for (let i = 0; i < 10; i++) addRecord({ balls: 35 + i, mode: 'line', won: true });
        const records = loadRecords();
        expect(records.plays).toBe(15);
        expect(records.wins).toBe(14);
        expect(records.top).toHaveLength(11);
        expect(bestOf(records)).toBe(30);
        expect(bestOf(records, 'corners')).toBe(60);
    });

    it('玉の数が多い形の勝ちも残り、前の版の保存は引き継ぐ', () => {
        const old = Array.from({ length: 10 }, (_, i) => ({ balls: 30 + i, mode: 'line' }));
        store.set('bingo.records', JSON.stringify({ plays: 10, wins: 10, top: old }));
        expect(loadRecords().top).toEqual(old);
        expect(addRecord({ balls: 70, mode: 'full', won: true })).toMatchObject({ best: true, rank: 1 });
        expect(addRecord({ balls: 72, mode: 'full', won: true })).toMatchObject({ best: false, rank: 2 });
        expect(loadRecords().top).toHaveLength(12);
    });

    it('壊れた記録は空として読む', () => {
        store.set('bingo.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, wins: 0, top: [] });
        store.set('bingo.records', JSON.stringify({ plays: 3, top: [{ balls: 12 }, { balls: 'x' }] }));
        expect(loadRecords()).toEqual({ plays: 3, wins: 0, top: [{ balls: 12 }] });
    });
});

describe('ローカルのゲーム', () => {
    beforeEach(() => store.clear());
    const setup = () => ({ players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 12, mode: 'corners', cards: 2 }, level: 'strong' });

    it('時計を進めると進み、保存した記録から続きを再現できる。終わると保存を消し、結果を1回だけ記録する', () => {
        let now = 0;
        const recorded = [];
        const controller = new LocalGameController(setup(), { onRecord: (r) => recorded.push(r) }, { clock: () => now, autoStart: false });
        expect(loadSavedGame()).not.toBe(null);
        for (let i = 0; i < 4000 && !controller.game.isOver(); i++) {
            now += 100;
            controller.tick();
            // 人は、印をつけられる数字があればつけ、そろえば宣言する
            const move = controller.hint();
            if (move) controller.send(move);
            if (i === 200) {
                const saved = loadSavedGame();
                const again = new LocalGameController(saved, {}, { clock: () => now, autoStart: false });
                expect(again.game.called).toEqual(controller.game.called);
                expect(again.now()).toBeGreaterThanOrEqual(controller.game.lastT);
            }
        }
        expect(controller.game.isOver()).toBe(true);
        expect(loadSavedGame()).toBe(null);
        expect(recorded).toHaveLength(1);
        expect(loadRecords().plays).toBe(1);
        controller.save();
        expect(loadRecords().plays).toBe(1);
    });

    it('時計を止めている間は進まず、操作も受けない', () => {
        let now = 0;
        const controller = new LocalGameController(setup(), {}, { clock: () => now, autoStart: false });
        controller.pause();
        now += 60000;
        controller.tick();
        expect(controller.game.called).toHaveLength(0);
        expect(controller.send({ type: 'claim' })).toBe(false);
        controller.resume();
        now += 3000;
        controller.tick();
        expect(controller.game.called.length).toBe(1);
    });

    it('印・宣言以外の操作は受けない', () => {
        const controller = new LocalGameController(setup(), {}, { autoStart: false });
        expect(controller.send({ type: 'draw' })).toBe(false);
        expect(controller.send({ type: 'close' })).toBe(false);
    });
});
