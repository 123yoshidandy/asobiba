import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { loadRecords } from '../public/js/records.js';
import { suggest } from '../public/js/cpu-player.js';

const players = [{ name: 'あ', isCPU: false }, { name: 'い', isCPU: false }];
const finish = (controller) => {
    for (let n = 0; n < 100 && !controller.game.isOver(); n++) {
        const [seat] = controller.game.actors();
        controller.game.applyCommand(seat, suggest(controller.game, seat));
        controller.save();
    }
};

describe('終局のあとの待った', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('戻して読み込み直してから打ち直しても、成績は1回だけ数える', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        });
        const first = new LocalGameController({ players, options: { seed: 1 }, level: 'normal' });
        finish(first);
        expect(loadRecords().plays).toBe(1);
        expect(first.undo()).toBe(true);
        const second = new LocalGameController(loadSavedGame());
        finish(second);
        expect(second.game.isOver()).toBe(true);
        expect(loadRecords().plays).toBe(1);
    });
});
