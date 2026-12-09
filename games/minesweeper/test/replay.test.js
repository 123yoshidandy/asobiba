import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, mixSeed, LEVEL_IDS, MARK_FLAG, MARK_QUESTION } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める（旗・はてな・開く・まわりを開く）
function playRandomly(seed, level, steps, options = {}) {
    const game = createGame({ seed, level, ...options });
    const random = createRandom(seed ^ 0x5bd1e995);
    const cells = game.cols * game.rows;
    for (let step = 0; step < steps && game.status !== 'won' && game.status !== 'lost'; step++) {
        const i = Math.floor(random() * cells);
        const kind = random();
        const command = kind < 0.6 ? { type: 'open', i } : kind < 0.8 ? { type: 'mark', i, mark: random() < 0.5 ? MARK_FLAG : MARK_QUESTION } : { type: 'chord', i };
        applyCommand(game, command);
    }
    return game;
}

describe('記録からの再現', () => {
    it.each(LEVEL_IDS)('シード・難しさ・操作の列から、同じ局面になる（%s）', (level) => {
        for (let k = 0; k < 20; k++) {
            const game = playRandomly(mixSeed(1234, k), level, 80);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, level: game.level, commands: game.commands })).toEqual(game);
        }
    });

    it('最初から開けた盤（start・layout つき）も、同じ局面になる', () => {
        for (let k = 0; k < 10; k++) {
            const options = { start: (k * 17) % 81, layout: mixSeed(77, k) };
            const game = playRandomly(mixSeed(5, k), 'beginner', 60, options);
            expect(replay({ seed: game.seed, level: game.level, start: game.fixedStart, layout: game.layout, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 'intermediate', 100);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, level: game.level, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, level: 'beginner', commands: [{ type: 'chord', i: 0 }] })).toThrow();
    });
});
