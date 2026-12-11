import { describe, it, expect, beforeEach } from 'vitest';
import { addRecord, loadRecords } from '../public/js/records.js';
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

    it('遊んだ回数・勝った回数を数え、連勝（今と最高）を残す。最高の更新を知らせる', () => {
        expect(addRecord({ won: true }).bestStreak).toBe(false); // 1連勝は更新に数えない
        expect(addRecord({ won: true }).bestStreak).toBe(true);  // 2連勝
        expect(addRecord({ won: true }).bestStreak).toBe(true);  // 3連勝
        expect(addRecord({ won: false }).bestStreak).toBe(false);
        expect(addRecord({ won: true }).bestStreak).toBe(false); // 1連勝に戻った
        const records = loadRecords();
        expect(records.plays).toBe(5);
        expect(records.wins).toBe(4);
        expect(records.streak).toBe(1);
        expect(records.bestStreak).toBe(3);
    });

    it('直近10回の履歴だけを、新しい順に残す。遊んだルールも残る', () => {
        for (let i = 0; i < 13; i++) addRecord({ rule: i === 12 ? 'misere' : 'normal', piles: 4, limit: 2, moves: i + 1, won: i % 2 === 0 }, new Date(2026, 0, 1 + i));
        const records = loadRecords();
        expect(records.plays).toBe(13);
        expect(records.recent).toHaveLength(10);
        expect(records.recent[0]).toMatchObject({ moves: 13, rule: 'misere', piles: 4, limit: 2, won: true });
    });

    it('壊れた記録は空として読む。知らない値の履歴は既定に直す', () => {
        store.set('nim.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, wins: 0, streak: 0, bestStreak: 0, recent: [] });
        store.set('nim.records', JSON.stringify({ plays: 2, wins: 1, recent: [{ rule: 'zzz', piles: 99, level: 'hard', won: 1 }, null] }));
        const records = loadRecords();
        expect(records.recent).toHaveLength(1);
        expect(records.recent[0]).toMatchObject({ rule: 'normal', piles: 3, level: 'strong', won: true });
    });
});

describe('ローカルのゲームコントローラー', () => {
    beforeEach(() => store.clear());

    const setup = { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 3, piles: 3 }, level: 'normal' };

    it('操作のたびに保存し、保存から続きを再現できる', () => {
        const c = new LocalGameController(setup);
        c.send({ type: 'take', pile: 2, count: 3 });
        const saved = JSON.parse(store.get('nim.save'));
        expect(saved.commands).toHaveLength(1);
        expect(saved.level).toBe('normal');
        const again = new LocalGameController(saved);
        expect(JSON.stringify(again.game.persist())).toBe(JSON.stringify(c.game.persist()));
        c.stop();
        again.stop();
    });

    it('終わったら、保存を消して勝ち負けと巡数を記録に足す（二重に数えない）', () => {
        const c = new LocalGameController({ ...setup, players: [{ name: 'あなた', isCPU: true }, { name: 'CPU', isCPU: true }] });
        c.humanSeat = 0;
        let steps = 0;
        while (!c.game.isOver() && steps++ < 1000) runCpuStep(c.game, c.game.turn, PROFILES.normal);
        c.save();
        c.save();
        expect(store.has('nim.save')).toBe(false);
        const records = loadRecords();
        expect(records.plays).toBe(1);
        expect(records.recent[0]).toMatchObject({ rule: 'normal', piles: 3 });
        expect(records.wins).toBe(c.game.winners.includes(0) ? 1 : 0);
        c.stop();
    });

    it('ヒントは人の番のおすすめ。人の番でなければ null', () => {
        const c = new LocalGameController(setup);
        expect(c.hint()).toEqual({ type: 'take', pile: 0, count: 2 });
        c.stop();
    });
});
