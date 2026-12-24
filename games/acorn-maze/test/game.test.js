import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, step, restore, replay, RULES, LEVELS, START, UNIT } from '../public/js/game.js';
import { buildMaze, distances, isOpen, COLS, ROWS, DIRS } from '../public/js/maze.js';

const run = (state, frames) => { for (let i = 0; i < frames && state.phase === 'play'; i++) step(state); return state; };
// 追っ手を出さずに、いちばん近いどんぐりを拾いつづける
function collect(state) {
    while (state.phase === 'play') {
        const p = state.player;
        for (const c of state.chasers) c.wait = 99;
        if (p.t === 0 && !state.ready) {
            const found = [0, 1, 2, 3].map(d => ({ d, x: p.x + DIRS[d][0], y: p.y + DIRS[d][1] })).filter(n => isOpen(state.grid, n.x, n.y));
            const maps = state.food.flatMap((v, i) => (v === 1 ? [i] : []));
            const from = distances(state.grid, p.x, p.y);
            const goal = maps.reduce((a, b) => (from[b] < from[a] ? b : a));
            const to = distances(state.grid, goal % COLS, Math.floor(goal / COLS));
            const best = found.reduce((a, b) => (to[b.y * COLS + b.x] < to[a.y * COLS + a.x] ? b : a));
            applyCommand(state, { type: 'turn', dir: best.d });
        }
        step(state);
    }
    return state;
}

describe('迷路', () => {
    it('どのマスへも行けて、行き止まりがない', () => {
        for (let seed = 0; seed < 100; seed++) {
            const grid = buildMaze(seed);
            const dist = distances(grid, START.x, START.y);
            for (let y = 0; y < ROWS; y++) {
                for (let x = 0; x < COLS; x++) {
                    if (!isOpen(grid, x, y)) continue;
                    expect(dist[y * COLS + x]).toBeGreaterThanOrEqual(0);
                    expect(DIRS.filter(([dx, dy]) => isOpen(grid, x + dx, y + dy)).length).toBeGreaterThanOrEqual(2);
                }
            }
        }
    });
});

describe('遊び', () => {
    it('全部の面を拾い切ると、クリアになる', () => {
        const state = collect(createGame(3, 'easy'));
        expect(state.phase).toBe('clear');
        expect(state.stage).toBe(5);
        expect(state.frame / 60).toBeGreaterThan(60);
    });

    it('じっとしていると、つかまって終わる', () => {
        for (const level of LEVELS) expect(run(createGame(1, level), 60 * 600).phase).toBe('over');
    });

    it('むずかしいほど、追っ手が多くて速い', () => {
        expect(RULES.easy.chasers).toBeLessThan(RULES.strong.chasers);
        expect(RULES.easy.speed).toBeLessThan(RULES.strong.speed);
        expect(RULES.easy.lives).toBeGreaterThan(RULES.strong.lives);
    });

    it('逆向きは、道の途中でもすぐに戻る', () => {
        const state = createGame(1);
        state.ready = 0;
        const dir = [0, 1, 2, 3].find(d => isOpen(state.grid, START.x + DIRS[d][0], START.y + DIRS[d][1]));
        applyCommand(state, { type: 'turn', dir });
        run(state, 5);
        const t = state.player.t;
        expect(t).toBeGreaterThan(0);
        applyCommand(state, { type: 'turn', dir: (dir + 2) % 4 });
        run(state, 1);
        expect(state.player.t).toBeGreaterThan(UNIT - t);
    });
});

describe('記録からの再現', () => {
    it('同じ種と同じ操作なら、同じ結果になる', () => {
        const state = createGame(12, 'normal');
        for (let i = 0; i < 2000 && state.phase === 'play'; i++) {
            if (i % 37 === 0) applyCommand(state, { type: 'turn', dir: (i / 37) % 4 });
            step(state);
        }
        expect(replay(12, 'normal', state.log, state.frame)).toEqual(state);
    });
});

describe('途中の保存', () => {
    it('JSON にして戻すと、同じように続く。壊れた保存と終わった回は読まない', () => {
        const state = run(createGame(8), 300);
        const back = restore(JSON.parse(JSON.stringify(state)));
        run(state, 200);
        run(back, 200);
        expect(back).toEqual(state);
        expect(restore(null)).toBeNull();
        expect(restore({ version: 1 })).toBeNull();
        expect(restore({ ...createGame(1), phase: 'over' })).toBeNull();
    });
});
