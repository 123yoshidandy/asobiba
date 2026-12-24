import { describe, it, expect } from 'vitest';
import { STAGES, LEVELS, BALL_BONUS, createGame, applyCommand, step, runShot, restore, replay, targetsLeft, canShoot, launchVelocity } from '../public/js/game.js';

const shoot = (state, dx, dy) => {
    const ok = applyCommand(state, { type: 'shoot', dx, dy });
    runShot(state);
    return ok;
};

// 面ごとに、倒しきれる撃ち方（引いた分）。面の形を変えたら、撃って探し直す
const ANSWERS = [
    [[-100, -13]], [[-100, -13]], [[-100, -10]], [[-100, 8]], [[-95, 5]], [[-100, 5]],
    [[-20, 80], [-95, -34]], [[-35, 53], [-65, 23]], [[-100, 5], [-100, -13]], [[-95, -28], [-100, 8]],
    [[-35, 38], [-30, 62], [-50, 23]], [[-45, 56], [-85, 38]]
];

describe('面', () => {
    it.each(ANSWERS.map((shots, i) => [i + 1, shots]))('%i 面は、むずかしいの玉の数でも倒しきれる', (stage, shots) => {
        const state = createGame(stage, 'strong');
        for (const [dx, dy] of shots) expect(shoot(state, dx, dy)).toBe(true);
        expect(state.phase).toBe('clear');
        expect(targetsLeft(state)).toBe(0);
    });

    it('はじめの形は、放っておいても崩れない', () => {
        expect(ANSWERS).toHaveLength(STAGES);
        for (let stage = 1; stage <= STAGES; stage++) {
            const state = createGame(stage);
            const before = JSON.stringify(state.blocks);
            step(state);
            expect(JSON.stringify(state.blocks), `${stage} 面`).toBe(before);
        }
    });

    it('やさしいほど、玉が多い', () => {
        const [easy, normal, strong] = LEVELS.map(level => createGame(1, level).balls);
        expect(easy).toBeGreaterThan(normal);
        expect(normal).toBeGreaterThan(strong);
    });
});

describe('操作', () => {
    it('引いた向きと逆へ飛び、短すぎると放たない', () => {
        expect(launchVelocity(-100, 0).vx).toBeGreaterThan(0);
        expect(launchVelocity(-3, 3)).toBeNull();
        const state = createGame(1);
        expect(applyCommand(state, { type: 'shoot', dx: -3, dy: 3 })).toBe(false);
        expect(applyCommand(state, { type: 'shoot', dx: 0.5, dy: 50 })).toBe(false);
    });

    it('玉が飛んでいる間は、次を放てない', () => {
        const state = createGame(1);
        applyCommand(state, { type: 'shoot', dx: -60, dy: 40 });
        expect(canShoot(state)).toBe(false);
    });

    it('玉がなくなると終わり', () => {
        const state = createGame(1, 'strong');
        while (state.phase === 'play') shoot(state, 100, -20);
        expect(state.phase).toBe('over');
    });
});

describe('記録からの再現', () => {
    it('同じ撃ち方なら、同じ結果になる', () => {
        const state = createGame(11, 'normal');
        for (const [dx, dy] of ANSWERS[10]) shoot(state, dx, dy);
        expect(replay(11, 'normal', state.log, state.frame)).toEqual(state);
    });
});

describe('途中の保存', () => {
    it('JSON にして戻すと、同じように続く。壊れた保存と終わった回は読まない', () => {
        const state = createGame(11, 'easy');
        shoot(state, -35, 38);
        const back = restore(JSON.parse(JSON.stringify(state)));
        shoot(state, -30, 62);
        shoot(back, -30, 62);
        expect(back).toEqual(state);
        expect(restore(null)).toBeNull();
        expect(restore({ version: 1 })).toBeNull();
        expect(restore({ ...createGame(1), phase: 'over' })).toBeNull();
    });
});

describe('クリアの点', () => {
    it('残った玉1つにつきボーナスが加わる', () => {
        const state = createGame(1, 'normal');
        state.blocks = [];
        step(state);
        expect(state.phase).toBe('clear');
        expect(state.score).toBe(state.balls * BALL_BONUS);
    });
});
