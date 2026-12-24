import { describe, it, expect } from 'vitest';
import * as g from '../public/js/game.js';
import { playGame } from '../public/js/bot.js';

const run = (state, frames) => { for (let i = 0; i < frames; i++) g.step(state); };
const turn = (state, dir) => g.applyCommand(state, { type: 'turn', dir });
// 敵を左上の隅に集めて動かなくする
const park = (state) => state.balls.forEach(b => Object.assign(b, { x: 3.5, y: 3.5, vx: 0, vy: 0 }));

describe('盤と面', () => {
    it('縁だけが土地で、難しいほど・面が進むほど、敵が多く速い', () => {
        const state = g.createGame({ level: 'normal', seed: 1 });
        expect(g.percentOf(state)).toBe(0);
        expect(g.cellAt(state, 0, 0)).toBe(g.LAND);
        expect(g.cellAt(state, 10, 10)).toBe(g.EMPTY);
        for (const level of g.LEVELS) {
            expect(g.ballCount(level, g.STAGES)).toBeGreaterThan(g.ballCount(level, 1));
            expect(g.ballSpeed(level, 2)).toBeGreaterThan(g.ballSpeed(level, 1));
        }
        expect(g.ballSpeed('strong', 1)).toBeGreaterThan(g.ballSpeed('easy', 1));
    });

    it('同じ seed なら、同じ盤になる', () => {
        expect(g.createGame({ seed: 5 })).toEqual(g.createGame({ seed: 5 }));
        expect(g.createGame({ seed: 5 }).balls).not.toEqual(g.createGame({ seed: 6 }).balls);
    });
});

describe('線と陣地', () => {
    it('横切って戻ると、敵のいない側が土地になり、自分は止まる', () => {
        const state = g.createGame({ level: 'easy', seed: 1 });
        park(state);
        turn(state, 1);
        run(state, g.MOVE_FRAMES * 60);
        expect(state.drawing).toBe(false);
        expect(state.dir).toBe(0);
        expect(state.grid.includes(g.TRAIL)).toBe(false);
        // 敵は左側にいるので、右側が取れる
        expect(g.cellAt(state, 30, 20)).toBe(g.LAND);
        expect(g.cellAt(state, 10, 20)).toBe(g.EMPTY);
        expect(g.percentOf(state)).toBeGreaterThan(40);
    });

    it('線を引いている間は、止まれず、来た道へ戻れない。自分の線に触れるとミス', () => {
        const state = g.createGame({ level: 'normal', seed: 1 });
        park(state);
        turn(state, 1);
        run(state, g.MOVE_FRAMES * 8);
        expect(state.drawing).toBe(true);
        expect(turn(state, 0)).toBe(false);
        expect(turn(state, 3)).toBe(false);
        for (const dir of [2, 3, 4]) {
            turn(state, dir);
            run(state, g.MOVE_FRAMES * (dir === 3 ? 1 : 2));
        }
        expect(state.lives).toBe(g.RULES.normal.lives - 1);
        expect(state.grid.includes(g.TRAIL)).toBe(false);
        expect(state.player).toEqual({ x: g.W >> 1, y: g.H - g.EDGE });
    });

    it('敵が線に触れるとミス。残りがなくなると終わり', () => {
        const state = g.createGame({ level: 'strong', seed: 1 });
        while (state.phase === 'play') {
            park(state);
            turn(state, 1);
            run(state, g.MOVE_FRAMES * 8);
            if (state.drawing) Object.assign(state.balls[0], { x: state.player.x + 0.5, y: state.player.y + 2.5 });
            run(state, g.MISS_FRAMES + 1);
        }
        expect(state.lives).toBe(0);
        expect(g.outcomeOf(state).won).toBe(false);
    });
});

describe('敵', () => {
    it('長く動かしても、球は空き地に、陸を回る敵は土地にいる', () => {
        const state = g.createGame({ level: 'strong', seed: 3 });
        state.stage = 6;
        state.walkers = [{ x: 4.5, y: 0.9, vx: 5, vy: 4 }];
        for (let i = 0; i < 3000; i++) {
            g.step(state);
            for (const b of state.balls) expect(g.cellAt(state, Math.floor(b.x), Math.floor(b.y))).toBe(g.EMPTY);
            for (const w of state.walkers) expect(g.cellAt(state, Math.floor(w.x), Math.floor(w.y))).toBe(g.LAND);
            if (state.phase !== 'play') break;
        }
    });
});

describe('保存と再現', () => {
    it('操作の記録から同じ局面になり、JSON にして戻しても同じように続く', () => {
        const state = g.createGame({ level: 'normal', seed: 9 });
        for (const dir of [1, 2, 3, 4, 1]) {
            turn(state, dir);
            run(state, 40);
        }
        expect(g.replay({ level: 'normal', seed: 9 }, state.log, state.frame)).toEqual(state);
        const back = g.restore(JSON.parse(JSON.stringify(state)));
        run(state, 100);
        run(back, 100);
        expect(back).toEqual(state);
        expect(g.restore(null)).toBeNull();
        expect(g.restore({ version: 1 })).toBeNull();
        expect(g.restore({ ...g.createGame(), phase: 'over' })).toBeNull();
    });
});

describe('自動の打ち手', () => {
    it.each(g.LEVELS)('%s は、最後の面まで取り切れる', (level) => {
        const state = playGame({ level, seed: 1 });
        expect(state.phase).toBe('won');
        expect(state.stage).toBe(g.STAGES);
    });
});
