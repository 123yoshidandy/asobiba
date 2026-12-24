import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, step, restore, replay, danger, buildLanes, RULES, LEVELS, STAGES, GOAL_ROW, UNIT } from '../public/js/game.js';

const run = (state, frames) => { for (let i = 0; i < frames && state.phase === 'play'; i++) step(state); return state; };
const copy = (state) => ({ ...state, player: { ...state.player }, log: [] });

// 0.4 秒先まで安全な手を選んで渡る
function walk(state, frames = 60 * 600) {
    for (let i = 0; i < frames && state.phase === 'play'; i++) {
        if (i % 18 === 0 && !state.ready) {
            const dir = [0, -1, 1, 3].find(d => {
                const next = copy(state);
                if (d >= 0) applyCommand(next, { type: 'move', dir: d });
                run(next, 24);
                return next.lives === state.lives;
            }) ?? 0;
            if (dir >= 0) applyCommand(state, { type: 'move', dir });
        }
        step(state);
    }
    return state;
}

describe('道と川', () => {
    it('シードと面から決まる', () => {
        expect(buildLanes(5, 1, 'normal')).toEqual(buildLanes(5, 1, 'normal'));
        expect(buildLanes(5, 1, 'normal')).not.toEqual(buildLanes(6, 1, 'normal'));
    });

    it('草地は安全で、丸太のない川は落ちる', () => {
        const state = createGame(1);
        expect(danger(state)).toBeNull();
        state.player.row = 6;
        state.lanes[6] = { ...state.lanes[6], items: [] };
        expect(danger(state)).toBe('water');
    });

    it('前へ進むと点が入り、巣に着くと次の道になる', () => {
        const state = createGame(1);
        state.ready = 0;
        state.player.row = GOAL_ROW - 1;
        state.lanes[GOAL_ROW - 1] = { type: 'river', dir: 1, speed: 1, items: [{ at: 0, len: 13 }] };
        state.player.x = 2 * UNIT;
        applyCommand(state, { type: 'move', dir: 0 });
        step(state);
        expect(state.stage).toBe(2);
        expect(state.score).toBeGreaterThan(200);
    });

    it('時間を使い切ると、残りがへる', () => {
        const state = run(createGame(1), 60 * 47);
        expect(state.lives).toBe(RULES.normal.lives - 1);
    });
});

describe('通しで遊ぶ', () => {
    it.each(['easy', 'normal'])('%s：考えの浅い渡り方でも、ほとんど帰り着く', (level) => {
        const clears = [1, 2, 3, 4, 5].map(seed => walk(createGame(seed, level))).filter(s => s.phase === 'clear');
        expect(clears.length).toBeGreaterThanOrEqual(4);
        for (const s of clears) expect(s.stage).toBe(STAGES);
    });

    it('むずかしいほど、残りが少ない', () => {
        const [easy, normal, strong] = LEVELS.map(level => RULES[level].lives);
        expect(easy).toBeGreaterThan(normal);
        expect(normal).toBeGreaterThan(strong);
    });
});

describe('記録からの再現', () => {
    it('同じ種と同じ操作なら、同じ結果になる', () => {
        const state = walk(createGame(2, 'normal'), 1500);
        expect(replay(2, 'normal', state.log, state.frame)).toEqual(state);
    });
});

describe('途中の保存', () => {
    it('JSON にして戻すと、同じように続く。壊れた保存と終わった回は読まない', () => {
        const state = walk(createGame(8), 600);
        const back = restore(JSON.parse(JSON.stringify(state)));
        walk(state, 300);
        walk(back, 300);
        expect({ ...back, log: [] }).toEqual({ ...state, log: [] });
        expect(restore(null)).toBeNull();
        expect(restore({ version: 1 })).toBeNull();
        expect(restore({ ...createGame(1), phase: 'over' })).toBeNull();
    });
});
