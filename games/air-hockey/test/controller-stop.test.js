import { describe, it, expect, vi } from 'vitest';
import { OnlinePredictor } from '../public/js/game-controller.js';
import { createGame, snapshot } from '../public/js/game.js';

describe('OnlinePredictor.stop', () => {
    it('stop すると、待っている操作の送信が走らない', () => {
        vi.useFakeTimers();
        try {
            const send = vi.fn();
            const game = createGame([{ name: 'A' }, { name: 'B' }], { seed: 1 });
            const online = { net: { send, serverNow: () => Date.now() }, seat: 0, getView: () => ({ snap: snapshot(game), you: 0 }) };
            const p = new OnlinePredictor(online);
            p.sync();
            p.move(0, 100, 800);
            p.move(0, 110, 810);
            const sent = send.mock.calls.length;
            p.stop();
            vi.advanceTimersByTime(500);
            expect(send.mock.calls.length).toBe(sent);
        } finally {
            vi.useRealTimers();
        }
    });
});
