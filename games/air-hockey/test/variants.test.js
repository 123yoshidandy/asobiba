import { describe, expect, it } from 'vitest';
import { createGame, step, snapshot, fromSnapshot } from '../public/js/game.js';
import { goalShift } from '../public/js/table.js';

const cpus = (options) => createGame([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 9, points: 5, ...options });

describe('パック2個・動くゴール', () => {
    for (const options of [{ pucks: 2 }, { moving: true }, { pucks: 2, moving: true }]) {
        for (const level of ['easy', 'normal', 'strong']) {
            it(`${JSON.stringify(options)}・${level}：CPU どうしで決着する`, () => {
                const game = cpus({ ...options, level });
                for (let i = 0; i < 72000 && game.phase !== 'over'; i++) step(game);
                expect(game.phase).toBe('over');
            });
        }
    }

    it('状態の写しから、同じように続く', () => {
        const a = cpus({ pucks: 2, moving: true });
        for (let i = 0; i < 400; i++) step(a);
        const b = fromSnapshot(JSON.parse(JSON.stringify(snapshot(a))));
        for (let i = 0; i < 400; i++) { step(a); step(b); }
        expect(snapshot(b)).toEqual(snapshot(a));
    });

    it('指定がなければ、今までどおり。ゴールは上下で逆に動く', () => {
        const game = cpus({});
        expect(game.puck2).toBeUndefined();
        expect(goalShift(120, 0, false)).toBe(0);
        expect(goalShift(120, 0, true)).toBe(-goalShift(120, 1, true));
    });
});
