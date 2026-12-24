import { test, expect, vi } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';

test('続きから同じ局面に戻り、渡している間はお題が出ない。終わると保存が消える', () => {
    const map = new Map();
    vi.stubGlobal('localStorage', { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) });
    const controller = new LocalGameController({ players: [{ name: 'a' }, { name: 'b' }, { name: 'c' }], options: { seed: 3 } });
    expect(controller.getView().word).toBeNull();
    controller.reveal();
    expect(controller.getView().word).not.toBeNull();
    controller.send({ type: 'ready' });
    expect(controller.getView().word).toBeNull();
    const resumed = new LocalGameController(loadSavedGame());
    expect(resumed.game.persist()).toEqual(controller.game.persist());
    for (let i = 0; i < 30 && !resumed.game.isOver(); i++) {
        if (resumed.game.phase === 'vote' && !resumed.voting) resumed.startVote();
        resumed.reveal();
        const seat = resumed.holder;
        const { phase } = resumed.game;
        resumed.send(phase === 'reveal' ? { type: 'ready' } : phase === 'vote' ? { type: 'vote', target: resumed.game.targetsOf(seat)[0] } : { type: 'answer', choice: 0 });
    }
    expect(resumed.game.isOver()).toBe(true);
    expect(loadSavedGame()).toBeNull();
    vi.unstubAllGlobals();
});
