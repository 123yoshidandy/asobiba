// ゲームの土台：受け付けた操作だけが残り、同じ対局を作り直せる
import { describe, expect, it } from 'vitest';
import BaseGame from '../src/core.js';

class Counter extends BaseGame {
    constructor(players, options = {}) {
        super(players, options.seed);
        this.options = { seed: this.seed };
        this.state = { total: 0, result: null };
        this.current = 0;
    }

    apply(seat, { value }) {
        if (!(value > 0)) return '数が要ります';
        this.state.total += value;
        this.current = 1 - seat;
        return { value };
    }
}

describe('ゲームの土台', () => {
    it('断った操作は残さず、記録から再現する', () => {
        const game = new Counter([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 7 });
        expect(game.applyCommand(1, { value: 1 })).toBe(false);
        expect(game.applyCommand(0, { value: 0 })).toBe(false);
        expect(game.applyCommand(0, { value: 3, extra: 1 })).toBe(true);
        const { players, options, commands } = game.persist();
        expect(commands).toEqual([{ playerId: 0, command: { value: 3 } }]);
        expect(Counter.replay(players, options, commands).state.total).toBe(3);
    });
});
