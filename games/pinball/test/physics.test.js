import { describe, it, expect } from 'vitest';
import { createRandom } from '../public/js/random.js';
import { createWorld, DT, energyOf, MAX_SPEED, step } from '../public/js/physics.js';
import { BALL_R, FLIPPERS, H, W } from '../public/js/table.js';

const NONE = { left: false, right: false };
const BOTH = { left: true, right: true };

// 台の中にいるはずの位置か（上のアーチ・左右の壁・天井の内側。下は落ちる口なので見ない）
function insideTable(x, y) {
    if (x < 8 - 1 || x > 392 + 1) return false;
    if (y < -1) return false;
    if (y < 200) return Math.hypot(x - 200, y - 200) <= 192 + 1;
    return true;
}

function freeBall(world, x, y, vx, vy) {
    Object.assign(world.ball, { x, y, vx, vy, held: false });
}

describe('壁を通り抜けない', () => {
    it('最高速（上限）で、いろいろな向きに打っても、台の外へ出ない', () => {
        const rand = createRandom(7);
        for (let n = 0; n < 60; n++) {
            const world = createWorld();
            const angle = rand() * Math.PI * 2;
            const speed = 900 + rand() * (MAX_SPEED - 900);
            freeBall(world, 60 + rand() * 280, 100 + rand() * 40, Math.cos(angle) * speed, Math.sin(angle) * speed);
            for (let t = 0; t < 120 * 20; t++) {
                // 半分は、フリッパーを上げたままにして、ボールを長く台の中に留める（落ちると、そこで終わる）
                const drained = step(world, n % 2 ? BOTH : NONE, rand);
                const { x, y } = world.ball;
                expect(insideTable(x, y), `n=${n} t=${t} (${x.toFixed(1)}, ${y.toFixed(1)})`).toBe(true);
                if (drained) break;
            }
        }
    });

    it('ボールの速さは、上限を超えない（1 回の細かい刻みの動きが半径より十分に小さい）', () => {
        const rand = createRandom(3);
        const world = createWorld();
        freeBall(world, 200, 100, 3000, 3000);
        let top = 0;
        for (let t = 0; t < 120 * 5; t++) {
            step(world, NONE, rand);
            top = Math.max(top, Math.hypot(world.ball.vx, world.ball.vy));
        }
        expect(top).toBeLessThanOrEqual(MAX_SPEED * 1.02);
        expect((MAX_SPEED * DT) / 4).toBeLessThan(BALL_R / 2);
    });

    it('動いているフリッパーも、通り抜けない（両方上げると、間は通れない）', () => {
        const rand = createRandom(5);
        for (let x = 126; x <= 242; x += 6) {
            const world = createWorld();
            // 上げきったあとで落とす
            for (let t = 0; t < 30; t++) step(world, BOTH, rand);
            freeBall(world, x, 540, 0, 1400);
            for (let t = 0; t < 120; t++) {
                const drained = step(world, BOTH, rand);
                expect(drained, `x=${x} t=${t}`).toBe(false);
            }
        }
    });

    it('フリッパーを下げたままなら、間（まん中）へ落ちて、1個失う', () => {
        const rand = createRandom(5);
        const world = createWorld();
        freeBall(world, W / 2 - 16, 500, 0, 0);
        let drained = false;
        for (let t = 0; t < 120 * 6 && !drained; t++) drained = step(world, NONE, rand);
        expect(drained).toBe(true);
    });
});

describe('エネルギーが増え続けない', () => {
    // 弾く力（バンパー・スリングショット）を切った台で、ボールを跳ねさせ続ける
    it('弾く力のない台で、運動と位置のエネルギーの合計が、はじめより増えない', () => {
        const rand = createRandom(11);
        let worst = -Infinity;
        for (let n = 0; n < 12; n++) {
            const world = createWorld();
            world.kicks = false;
            const angle = rand() * Math.PI * 2;
            freeBall(world, 80 + rand() * 240, 120, Math.cos(angle) * 700, Math.sin(angle) * 700);
            const e0 = energyOf(world.ball);
            for (let t = 0; t < 120 * 40; t++) {
                const drained = step(world, NONE, rand);
                worst = Math.max(worst, energyOf(world.ball) - e0);
                if (drained) break;
            }
        }
        // めり込みを押し戻す分の、ごくわずかな増えだけを許す（はじめの運動エネルギーは 245000）
        expect(worst).toBeLessThan(2500);
    });

    it('台のどこにも当たらない空中でも、エネルギーは（空気の抵抗で）減る', () => {
        const rand = createRandom(1);
        const world = createWorld();
        freeBall(world, 200, 120, 100, 0);
        const e0 = energyOf(world.ball);
        for (let t = 0; t < 30; t++) step(world, NONE, rand);
        expect(energyOf(world.ball)).toBeLessThan(e0 + 1);
    });
});

describe('フリッパー', () => {
    it('上げると、のっているボールを上へ打ち返す', () => {
        const rand = createRandom(2);
        const world = createWorld();
        const def = FLIPPERS[0];
        // 休みの位置のフリッパーの軸の近くに、静かにのせて、すぐに上げる
        const px = def.px + 24;
        freeBall(world, px, def.py + 24 * Math.tan(def.rest) - 14, 0, 0);
        let peak = 0;
        for (let t = 0; t < 40; t++) {
            step(world, { left: true, right: false }, rand);
            peak = Math.max(peak, -world.ball.vy);
        }
        expect(peak).toBeGreaterThan(400);
    });
});

describe('止まったボール', () => {
    it('ターゲットの平らな上で止まったボールは、何も押さないと、台が弾き直す', () => {
        const rand = createRandom(4);
        const world = createWorld();
        world.targetsDown = world.targetsDown.map(() => false);
        // ターゲット（x=184, y=170）の真上に、静かにのせる
        freeBall(world, 184, 170 - 3.5 - BALL_R, 0, 0);
        let rescued = false;
        for (let t = 0; t < 120 * 6 && !rescued; t++) {
            step(world, NONE, rand);
            rescued = world.events.some(event => event.type === 'rescue');
            if (Math.abs(world.ball.x - 184) > 20 || world.ball.y > 190) break; // 転がり落ちたなら、止まっていない
        }
        const rolledOff = Math.abs(world.ball.x - 184) > 20 || world.ball.y > 190;
        expect(rescued || rolledOff).toBe(true);
    });
});

describe('決まった刻みで、描画の速さに依存しない', () => {
    it('同じ入力なら、何度やっても同じ位置になる（途中の区切り方によらない）', () => {
        const run = (chunks) => {
            const rand = createRandom(9);
            const world = createWorld();
            freeBall(world, 300, 150, -400, 200);
            let t = 0;
            while (t < 600) {
                for (let k = 0; k < chunks && t < 600; k++, t++) step(world, t % 90 < 30 ? { left: true, right: false } : NONE, rand);
            }
            return JSON.stringify(world.ball);
        };
        expect(run(1)).toBe(run(1));
        expect(run(1)).toBe(run(7)); // フレームごとに進める刻みの数が違っても、結果は同じ
    });

    it('台の高さと幅（H・W）が、キャンバスの比率の決まりと食い違わない', () => {
        expect(H / W).toBeGreaterThan(1.5);
    });
});
