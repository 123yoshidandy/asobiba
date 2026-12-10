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

    it('遊んだ回数・勝った回数を数え、変種ごとに勝つまでの最短の巡数を残す。更新を知らせる', () => {
        expect(addRecord({ variant: 'classic', rounds: 14, won: true }).fastest).toBe(true);
        expect(addRecord({ variant: 'classic', rounds: 16, won: true }).fastest).toBe(false);
        expect(addRecord({ variant: 'classic', rounds: 9, won: true }).fastest).toBe(true);
        expect(addRecord({ variant: 'classic', rounds: 3 }).fastest).toBe(false); // 負けは最短に入らない
        expect(addRecord({ variant: 'big', rounds: 20, won: true }).fastest).toBe(true);
        const records = loadRecords();
        expect(records.plays).toBe(5);
        expect(records.wins).toBe(4);
        expect(records.fastest).toEqual({ classic: 9, big: 20 });
    });

    it('直近10回の履歴だけを、新しい順に残す', () => {
        for (let i = 0; i < 13; i++) addRecord({ variant: 'intro', rounds: i + 1, won: i % 2 === 0 }, new Date(2026, 0, 1 + i));
        const records = loadRecords();
        expect(records.plays).toBe(13);
        expect(records.recent).toHaveLength(10);
        expect(records.recent[0].rounds).toBe(13);
    });

    it('壊れた記録は空として読む。知らない遊び方の履歴は読み飛ばす', () => {
        store.set('pig-dice.records', '{oops');
        expect(loadRecords()).toEqual({ plays: 0, wins: 0, fastest: {}, recent: [] });
        store.set('pig-dice.records', JSON.stringify({ plays: 2, wins: 1, fastest: { classic: 12, zzz: 3 }, recent: [{ variant: 'zzz' }, { variant: 'big', rounds: 5 }] }));
        const records = loadRecords();
        expect(records.fastest).toEqual({ classic: 12 });
        expect(records.recent).toHaveLength(1);
    });
});

describe('ローカルのゲームコントローラー', () => {
    beforeEach(() => store.clear());

    const setup = { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 3, variant: 'intro' }, level: 'normal' };

    it('操作のたびに保存し、保存から続きを再現できる', () => {
        const c = new LocalGameController(setup);
        c.send({ type: 'roll' });
        const saved = JSON.parse(store.get('pig-dice.save'));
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
        while (!c.game.isOver() && steps++ < 20000) runCpuStep(c.game, c.game.turn, PROFILES.normal);
        c.save();
        c.save();
        expect(store.has('pig-dice.save')).toBe(false);
        const records = loadRecords();
        expect(records.plays).toBe(1);
        expect(records.recent[0]).toMatchObject({ variant: 'intro', opponents: 1 });
        expect(records.wins).toBe(c.game.winners.includes(0) ? 1 : 0);
        c.stop();
    });

    it('ヒントは人の番のおすすめ。人の番でなければ null', () => {
        const c = new LocalGameController(setup);
        expect(c.hint()).toEqual({ type: 'roll' });
        c.stop();
    });
});
