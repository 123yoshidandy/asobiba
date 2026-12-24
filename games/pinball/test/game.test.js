import { describe, it, expect } from 'vitest';
import { isStill } from '../public/js/render.js';
import { applyCommand, CHARGE_TICKS, createGame, LAUNCH_MAX, LAUNCH_MIN, tick } from '../public/js/game.js';
import { BALLS, BUMPERS, LANES, MULT_MAX, POINTS, TARGETS } from '../public/js/table.js';

const run = (game, ticks) => { for (let i = 0; i < ticks; i++) tick(game); };

// ボールを自由にして、場所と速さを決める
function putBall(game, x, y, vx = 0, vy = 0) {
    Object.assign(game.world.ball, { x, y, vx, vy, held: false });
    game.phase = 'play';
}

describe('スプリングと打ち出し', () => {
    it('はじめは待ち（ready）で、ボールは通路の下にある', () => {
        const game = createGame(1);
        expect(game.phase).toBe('ready');
        expect(game.ballsLeft).toBe(BALLS);
        expect(game.world.ball.held).toBe(true);
    });

    it('長く引くほど強く打ち出す（引かないと LAUNCH_MIN、引ききると LAUNCH_MAX）', () => {
        const speedAfter = (hold) => {
            const game = createGame(4);
            applyCommand(game, { type: 'plunger', down: true });
            run(game, hold);
            applyCommand(game, { type: 'plunger', down: false });
            return -game.world.ball.vy;
        };
        expect(speedAfter(0)).toBeCloseTo(LAUNCH_MIN, 0);
        expect(speedAfter(CHARGE_TICKS / 2)).toBeCloseTo((LAUNCH_MIN + LAUNCH_MAX) / 2, 0);
        expect(speedAfter(CHARGE_TICKS * 3)).toBeCloseTo(LAUNCH_MAX, 0);
        expect(speedAfter(20)).toBeGreaterThan(speedAfter(10));
    });

    it('引ききると、ボールは台の上まで届く。引かないと届かず、通路に戻って待つ', () => {
        const strong = createGame(2);
        applyCommand(strong, { type: 'plunger', down: true });
        run(strong, CHARGE_TICKS);
        applyCommand(strong, { type: 'plunger', down: false });
        let top = Infinity;
        for (let i = 0; i < 400; i++) { tick(strong); top = Math.min(top, strong.world.ball.y); }
        expect(top).toBeLessThan(120);

        const weak = createGame(2);
        applyCommand(weak, { type: 'plunger', down: true });
        applyCommand(weak, { type: 'plunger', down: false });
        let returned = false;
        weak.emit = (event) => { if (event.type === 'return') returned = true; };
        run(weak, 400);
        expect(returned).toBe(true);
        expect(weak.phase).toBe('ready');
        expect(weak.ballsLeft).toBe(BALLS); // 戻っても、ボールは減らない
    });

    it('打ち出したあとの引く・離すは、何も起こさない', () => {
        const game = createGame(1);
        putBall(game, 200, 300);
        expect(applyCommand(game, { type: 'plunger', down: true })).toBe(false);
        expect(game.log).toEqual([]);
    });
});

describe('点と倍率', () => {
    it('バンパーに当たると 100 点（倍率がかかる）', () => {
        const game = createGame(1);
        const bumper = BUMPERS[0];
        putBall(game, bumper.x - 60, bumper.y, 300, 0);
        run(game, 60);
        expect(game.stats.bumper).toBeGreaterThanOrEqual(1);
        expect(game.score).toBeGreaterThanOrEqual(POINTS.bumper);
        const x2 = createGame(1);
        x2.multiplier = 2;
        putBall(x2, bumper.x - 60, bumper.y, 300, 0);
        run(x2, 4);
        const first = x2.stats.bumper ? x2.score : null;
        if (first !== null) expect(first % (POINTS.bumper * 2)).toBe(0);
        run(x2, 56);
        expect(x2.score).toBeGreaterThanOrEqual(POINTS.bumper * 2);
    });

    it('ターゲットを全部倒すとボーナスで、ターゲットが起き上がる', () => {
        const game = createGame(1);
        game.world.targetsDown = TARGETS.map((_, i) => i < TARGETS.length - 1);
        const last = TARGETS[TARGETS.length - 1];
        const cx = (last.a[0] + last.b[0]) / 2;
        putBall(game, cx, last.a[1] + 60, 0, -400);
        run(game, 60);
        expect(game.stats.bonus).toBe(1);
        expect(game.score).toBeGreaterThanOrEqual(POINTS.target + POINTS.targetsAll);
        expect(game.world.targetsDown.every(down => !down)).toBe(true);
    });

    it('レーンを3つ通ると倍率が上がり、レーンの灯りが消える（最大 ×5）', () => {
        const game = createGame(1);
        const through = (lane) => { putBall(game, lane.x, lane.y1 + 30, 0, -500); run(game, 30); };
        LANES.forEach(through);
        expect(game.multiplier).toBe(2);
        expect(game.lanes.every(lit => !lit)).toBe(true);
        for (let n = 0; n < 8; n++) LANES.forEach(through);
        expect(game.multiplier).toBe(MULT_MAX);
    });

    it('同じレーンを続けて通っても、点は1回だけ', () => {
        const game = createGame(1);
        const lane = LANES[0];
        putBall(game, lane.x, lane.y1 + 30, 0, -500);
        run(game, 30);
        const score = game.score;
        putBall(game, lane.x, lane.y1 + 30, 0, -500);
        run(game, 30);
        expect(game.score).toBe(score);
    });
});

describe('ボールを失う・終わり', () => {
    it('フリッパーの間に落ちると1個失い、倍率が戻って、次のボールが待つ', () => {
        const game = createGame(1);
        game.multiplier = 3;
        game.lanes = [true, false, false];
        putBall(game, 184, 700, 0, 100);
        run(game, 120 * 3);
        expect(game.ballsLeft).toBe(BALLS - 1);
        expect(game.multiplier).toBe(1);
        expect(game.lanes.some(Boolean)).toBe(false);
        expect(game.phase).toBe('ready');
        expect(game.world.ball.held).toBe(true);
    });

    it('3個とも失うと終わり（over）で、そのあとの操作は受け付けない', () => {
        const game = createGame(1);
        for (let n = 0; n < BALLS; n++) {
            putBall(game, 184, 700, 0, 100);
            run(game, 120 * 3);
        }
        expect(game.phase).toBe('over');
        expect(game.ballsLeft).toBe(0);
        expect(applyCommand(game, { type: 'flipper', side: 'left', down: true })).toBe(false);
        const t = game.tick;
        tick(game);
        expect(game.tick).toBe(t);
    });
});

describe('操作の記録', () => {
    it('操作は、入れた刻み（t）といっしょに残る。同じ状態への操作は記録しない', () => {
        const game = createGame(1);
        applyCommand(game, { type: 'flipper', side: 'left', down: true });
        applyCommand(game, { type: 'flipper', side: 'left', down: true });
        run(game, 5);
        applyCommand(game, { type: 'flipper', side: 'right', down: true });
        expect(game.log).toEqual([
            { t: 0, type: 'flipper', side: 'left', down: true },
            { t: 5, type: 'flipper', side: 'right', down: true }
        ]);
    });
});

describe('描き直しを止める条件', () => {
    const flash = { bumpers: [0], slings: [], targets: [], lanes: [] };
    it('一時停止中と終わったあとで、光りと揺れがないときだけ止める', () => {
        expect(isStill({ paused: false, phase: 'play', shake: 0, flash })).toBe(false);
        expect(isStill({ paused: true, phase: 'play', shake: 0, flash })).toBe(true);
        expect(isStill({ paused: false, phase: 'over', shake: 3, flash })).toBe(false);
        expect(isStill({ paused: false, phase: 'over', shake: 0, flash: { ...flash, bumpers: [0.4] } })).toBe(false);
    });
});
