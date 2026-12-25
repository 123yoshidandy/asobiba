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

describe('記録と保存', () => {
    beforeEach(() => store.clear());

    it('コースごとに、勝った手番の少ない順に残す', () => {
        expect(addRecord({ turns: 40, course: 'full', won: true }).best).toBe(true);
        expect(addRecord({ turns: 20, course: 'short', won: true }).best).toBe(true);
        expect(addRecord({ turns: 50, course: 'full', won: true }).best).toBe(false);
        addRecord({ turns: 9, course: 'full', won: false });
        const records = loadRecords();
        expect(records.plays).toBe(4);
        expect(records.wins).toBe(3);
        expect(bestOf(records, 'full')).toBe(40);
        expect(bestOf(records, 'short')).toBe(20);
    });

    it('1台で2人の途中の対局を保存して、続きから開ける', () => {
        const controller = new LocalGameController({ players: [{ name: 'A' }, { name: 'B' }], options: { seed: 3 } });
        expect(controller.send({ type: 'roll' })).toBe(true);
        expect(controller.getView().you).toBe(controller.game.turn);
        const saved = loadSavedGame();
        const again = new LocalGameController(saved);
        expect(again.getView()).toEqual(controller.getView());
        controller.stop();
        again.stop();
    });
});
