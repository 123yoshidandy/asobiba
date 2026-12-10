import { describe, it, expect, vi, afterEach } from 'vitest';
import { createGame, applyCommand, replay, legalDirs, LEVEL_IDS } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

afterEach(() => vi.restoreAllMocks());

// できる向きから、シード付きの乱数で選んで進める（ときどき1手戻す）
function playRandomly(seed, level, steps) {
    const game = createGame({ seed, level });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let step = 0; step < steps && !game.over; step++) {
        if (random() < 0.08) {
            applyCommand(game, { type: 'undo' });
            continue;
        }
        const dirs = legalDirs(game.board, game.size);
        if (!dirs.length) break;
        applyCommand(game, { type: 'move', dir: dirs[Math.floor(random() * dirs.length)] });
    }
    return game;
}

describe('記録からの再現', () => {
    it.each(LEVEL_IDS)('シード・難しさ・操作の列から、同じ局面になる（%s）', (level) => {
        for (let seed = 1; seed <= 15; seed++) {
            const game = playRandomly(seed * 7919, level, 200);
            expect(game.commands.length).toBeGreaterThan(0);
            const again = replay({ seed: game.seed, level: game.level, commands: game.commands });
            expect(again).toEqual(game);
        }
    });

    it('1手戻した記録（Z）も、そのまま再現できる', () => {
        const game = createGame({ seed: 5, level: 'normal' });
        applyCommand(game, { type: 'move', dir: legalDirs(game.board, 4)[0] });
        applyCommand(game, { type: 'undo' });
        applyCommand(game, { type: 'move', dir: legalDirs(game.board, 4)[0] });
        expect(game.commands).toMatch(/^[URDL]Z[URDL]$/);
        expect(replay({ seed: 5, level: 'normal', commands: game.commands })).toEqual(game);
    });

    it('同じシードで同じ展開、違うシードで違う展開（Math.random は使わない）', () => {
        const spy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random は使わない'); });
        const a = playRandomly(100, 'normal', 150);
        const b = playRandomly(100, 'normal', 150);
        const c = playRandomly(101, 'normal', 150);
        expect(a).toEqual(b);
        expect(a.board).not.toEqual(c.board);
        expect(spy).not.toHaveBeenCalled();
    });

    it('知らない文字は飛ばし、保存が壊れていても投げない', () => {
        expect(() => replay({ seed: 1, level: 'zzz', commands: 'L?!R' })).not.toThrow();
        expect(replay({ seed: 1, level: 'normal', commands: undefined }).moves).toBe(0);
    });
});
