import { describe, expect, it } from 'vitest';
import { COLS, ROWS, STAGE_COUNT, STAGE_GOAL, applyCommand, createGame, replay, stageWalls, step, summary } from '../public/js/game.js';
import { emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';
import { quickGame, walk } from './helpers.js';

describe('面', () => {
    it('どの面も、壁のないマスは全部つながっていて、始まりの先が空いている', () => {
        for (let n = 1; n <= STAGE_COUNT; n++) {
            const walls = new Set(stageWalls(n).map(c => c.y * COLS + c.x));
            const seen = new Set([10 * COLS + 6]);
            const stack = [[6, 10]];
            while (stack.length) {
                const [x, y] = stack.pop();
                for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
                    if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || walls.has(ny * COLS + nx) || seen.has(ny * COLS + nx)) continue;
                    seen.add(ny * COLS + nx);
                    stack.push([nx, ny]);
                }
            }
            expect(seen.size + walls.size, `面${n}`).toBe(COLS * ROWS);
            for (let x = 4; x <= 12; x++) expect(walls.has(10 * COLS + x), `面${n}`).toBe(false);
        }
    });

    it('エサを決まった数だけ食べるとクリア', () => {
        const game = quickGame('stage', 'easy', { stage: 2 });
        game.apples = STAGE_GOAL - 1;
        const head = game.snake[0];
        game.foods = [{ kind: 'apple', x: head.x + 1, y: head.y, ttl: null }];
        walk(game, 1);
        expect(game.phase).toBe('done');
        expect(summary(game)).toMatchObject({ cleared: true, full: false, stage: 2 });
        const stats = emptyStats();
        recordGame(stats, summary(game));
        expect(normalizeStats(stats).cleared.easy).toEqual([2]);
    });
});

describe('2匹', () => {
    it('どちらかが当たったら終わり', () => {
        const game = quickGame('duo');
        applyCommand(game, { type: 'turn', dir: 'up', who: 1 });
        while (game.phase === 'play') step(game);
        expect(game.reason).toBe('wall');
    });

    it('操作の記録から、同じ局面を作り直せる', () => {
        const game = createGame(5, 'duo', 'normal', { countdown: 0 });
        for (let i = 0; i < 30; i++) step(game);
        applyCommand(game, { type: 'turn', dir: 'down', who: 1 });
        applyCommand(game, { type: 'turn', dir: 'up' });
        for (let i = 0; i < 30; i++) step(game);
        const again = replay(5, 'duo', 'normal', game.log, { countdown: 0, maxFrames: game.frame });
        expect(again.snake).toEqual(game.snake);
        expect(again.mate.snake).toEqual(game.mate.snake);
    });
});
