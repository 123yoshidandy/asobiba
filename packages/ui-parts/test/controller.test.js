// 端末の中の対戦：2人で1台は手番の席から見て、CPU の番の席は操作できない
import { describe, expect, it } from 'vitest';
import BaseGame from '../src/core.js';
import { createController } from '../src/controller.js';

class Turns extends BaseGame {
    constructor(players, options) {
        super(players, 1);
        this.options = options;
        this.state = { result: null };
        this.current = 0;
    }

    apply(seat) {
        this.current = 1 - seat;
        return { type: 'pass' };
    }
}

const { Controller } = createController({
    Game: Turns,
    createGameView: (game, seat) => ({ seat }),
    runCpuStep: () => {},
    isCpuTurn: () => false,
    normalizeLevel: (level) => level ?? 'normal',
    saveKey: 'sample.save'
});

describe('端末の中の対戦', () => {
    it('2人で1台は、手番の席から見る', () => {
        const controller = new Controller({ players: [{ name: 'A' }, { name: 'B' }], options: {} });
        expect(controller.getView()).toEqual({ seat: 0 });
        expect(controller.send({ type: 'pass' })).toBe(true);
        expect(controller.getView()).toEqual({ seat: 1 });
    });

    it('CPU の番は、人は操作できない', () => {
        const controller = new Controller({ players: [{ name: 'A', isCPU: true }, { name: 'B' }], options: {} });
        expect(controller.getView()).toEqual({ seat: 1 });
        expect(controller.send({ type: 'pass' })).toBe(false);
    });
});
