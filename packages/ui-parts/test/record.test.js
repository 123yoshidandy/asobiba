// 記録と再現：受け付けた操作だけが残り、同じ対局を作り直せる
import { describe, expect, it } from 'vitest';
import RecordedGame from '../src/record.js';

class Counter extends RecordedGame {
    static COMMAND_FIELDS = { add: ['value'] };

    constructor(players, options) {
        super(players, options, { min: 2, max: 2 });
        this.total = 0;
    }

    handle(seat, { value }) {
        if (!(value > 0)) return this.fail('数が要ります');
        this.total += value;
        return true;
    }
}

describe('記録', () => {
    it('受け付けた操作を、決めた項目だけ残して再現する', () => {
        const game = new Counter([{ name: 'A' }, { name: 'B' }], { seed: 7 });
        expect(game.applyCommand(0, { type: 'add', value: 3, extra: 1 })).toBe(true);
        expect(game.applyCommand(1, { type: 'add', value: 0 })).toBe(false);
        expect(game.applyCommand(1, { type: 'toString' })).toBe(false);
        const { players, options, commands } = game.persist();
        expect(commands).toEqual([{ playerId: 0, command: { type: 'add', value: 3 } }]);
        expect(Counter.replay(players, options, commands).total).toBe(3);
    });
});
