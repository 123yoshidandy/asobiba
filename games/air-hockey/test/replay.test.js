import { describe, it, expect } from 'vitest';
import { createGame, step, applyCommand, replay, snapshot } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// 人2人が、決まった乱数でマレットを動かして遊ぶ（CPU は使わない）
function play(seed, frames) {
    const rand = createRandom(seed);
    const game = createGame([{ name: 'A' }, { name: 'B' }], { seed, points: 5 });
    for (let i = 0; i < frames; i++) {
        if (i % 7 === 0) applyCommand(game, { type: 'move', seat: i % 2, x: rand() * 600, y: rand() * 1000 });
        step(game);
    }
    return game;
}

describe('記録からの再現', () => {
    it('操作の記録（log）から再現すると、同じ局面になる', () => {
        const game = play(11, 4000);
        const again = replay(game.players, game.options, game.log, { frames: game.frame });
        expect(snapshot(again)).toEqual(snapshot(game));
    });
    it('何度再現しても同じ（決定的）', () => {
        const a = play(5, 3000);
        const b = play(5, 3000);
        expect(snapshot(a)).toEqual(snapshot(b));
        expect(a.log).toEqual(b.log);
    });
    it('CPU が入る試合も、シードと人の操作だけで再現できる', () => {
        const rand = createRandom(3);
        const game = createGame([{ name: 'A' }, { name: 'C', isCPU: true }], { seed: 3, level: 'normal', points: 5 });
        for (let i = 0; i < 6000; i++) {
            if (i % 9 === 0) applyCommand(game, { type: 'move', seat: 0, x: rand() * 600, y: 500 + rand() * 500 });
            step(game);
        }
        const again = replay(game.players, game.options, game.log, { frames: game.frame });
        expect(snapshot(again)).toEqual(snapshot(game));
    });
});
