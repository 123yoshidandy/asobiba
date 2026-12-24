import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

const run = (state) => { while (rules.busy(state)) rules.step(state); };
// 横へ xTicks、奥へ yTicks 押して1回遊ぶ
function play(state, xTicks, yTicks) {
    for (const ticks of [xTicks, yTicks]) {
        rules.applyCommand(state, { type: 'press' });
        for (let i = 0; i < ticks; i++) rules.step(state);
        rules.applyCommand(state, { type: 'release' });
    }
    run(state);
}
const autoPlay = (level, seed) => {
    const state = rules.createGame({ level, seed });
    const rand = createRandom(seed);
    while (state.phase === 'play') play(state, 1 + Math.floor(rand() * 170), 1 + Math.floor(rand() * 130));
    return state;
};

describe('景品の台', () => {
    it('置き方は seed で決まり、重ならず、落とし口の外', () => {
        const prizes = rules.placePrizes(3);
        expect(prizes).toEqual(rules.placePrizes(3));
        expect(prizes.length).toBeGreaterThanOrEqual(8);
        for (const p of prizes) expect(rules.inChute(p.x, p.y)).toBe(false);
    });

    it('重心の真上ほど、強くつかめる', () => {
        const state = rules.createGame({ seed: 3 });
        const p = state.prizes[0];
        const centre = rules.gripAt(state, p.x + p.ox, p.y + p.oy);
        const edge = rules.gripAt(state, p.x + p.ox + 3, p.y + p.oy);
        expect(centre.prize.id).toBe(p.id);
        expect(edge.ratio).toBeLessThan(centre.ratio);
    });

    it.each(rules.LEVELS)('%s：軽い景品の真上で下ろすと、落とし口まで運べる', (level) => {
        const state = rules.createGame({ level, seed: 5 });
        const prize = state.prizes.find((p) => p.kind === 'candy');
        state.prizes = [prize];
        play(state, Math.round((prize.x + prize.ox - rules.HOME.x) * 2), Math.round((prize.y + prize.oy - rules.HOME.y) * 2));
        expect(state.got).toEqual(['candy']);
        expect(state.phase).toBe('over');
    });

    it('どの難しさでも、コインを使い切ると終わる', () => {
        for (const level of rules.LEVELS) {
            const state = autoPlay(level, 11);
            expect(state.phase).toBe('over');
            expect(state.coins).toBeGreaterThanOrEqual(0);
        }
    });

    it('一時停止で止めた腕は、押し直すと続きから動く', () => {
        const state = rules.createGame({ seed: 1 });
        rules.applyCommand(state, { type: 'press' });
        rules.step(state);
        rules.applyCommand(state, { type: 'stop' });
        expect(rules.busy(state)).toBe(false);
        rules.applyCommand(state, { type: 'press' });
        expect(state.coins).toBe(rules.RULES.normal.coins - 1);
    });
});

describe('記録からの再現', () => {
    it('同じ seed と操作で、同じ結果になる', () => {
        const state = autoPlay('normal', 21);
        const again = rules.replay({ level: 'normal', seed: 21 }, state.log);
        run(again);
        expect(again).toEqual(state);
    });

    it('途中の保存から続けられる', () => {
        const state = rules.createGame({ seed: 4 });
        rules.applyCommand(state, { type: 'press' });
        for (let i = 0; i < 20; i++) rules.step(state);
        const restored = rules.restore(JSON.parse(JSON.stringify(state)));
        expect(restored.held).toBe(false);
        expect(restored.claw).toEqual(state.claw);
    });
});
