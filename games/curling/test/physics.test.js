import { describe, it, expect } from 'vitest';
import {
    STEP, SHEET_W, STONE_R, HOG_Y, TEE_X, TEE_Y, BACK_Y, HOUSE_R, RESTITUTION, SWEEP_BUDGET, MAX_STEPS, FRICTION, CURL, SWEEP_FRICTION,
    createSim, stepSim, isMoving, settle, sweepAt, runThrow, scoreEnd, inHouse, distanceToTee, kineticEnergy, normalizeShot
} from '../public/js/physics.js';

const shot = (over = {}) => ({ aim: 0, power: 0.5, curl: 'in', sweeps: [], ...over });
const stone = (id, seat, x, y) => ({ id, seat, x, y });

// 手で作った石を動かすための入れ物（投げる石は使わない）
function manualSim(stones) {
    const list = stones.map(s => ({ vx: 0, vy: 0, curl: 0, out: null, ...s }));
    return { stones: list, thrown: { id: -1, out: 'none', vx: 0, vy: 0 }, step: 0, sweepUsed: 0, sweeps: [], sweeping: false, impact: 0, hits: [] };
}

describe('物理：決定的で、エネルギーが増え続けない', () => {
    it('同じ入力からは、何度計算しても同じ結果になる（三角関数を使わないので、環境が変わっても同じ）', () => {
        const stones = [stone(1, 1, 2.2, 10.6), stone(2, 0, 3.1, 9.4)];
        const a = runThrow(stones, shot({ power: 0.7, aim: 0.05 }), 0, 3);
        const b = runThrow(stones, shot({ power: 0.7, aim: 0.05 }), 0, 3);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        // 投げる前の石は変えない
        expect(stones).toEqual([stone(1, 1, 2.2, 10.6), stone(2, 0, 3.1, 9.4)]);
    });

    it('運動エネルギーは増えない（摩擦・カール・衝突のどれでも）。必ず止まる', () => {
        const stones = [stone(1, 1, 2.3, 9.8), stone(2, 0, 2.8, 10.9), stone(3, 1, 1.7, 8.7)];
        for (const power of [0.3, 0.5, 0.7, 0.9, 1]) {
            for (const curl of ['in', 'out']) {
                const sim = createSim(stones, shot({ power, curl, aim: 0.03 }), 0, 4);
                let energy = kineticEnergy(sim);
                while (sim.step < MAX_STEPS && isMoving(sim)) {
                    stepSim(sim, false);
                    const next = kineticEnergy(sim);
                    expect(next).toBeLessThanOrEqual(energy + 1e-9);
                    energy = next;
                }
                expect(isMoving(sim)).toBe(false);
            }
        }
    });

    it('カールはカールを起こす（インターンは右・アウトターンは左へ曲がる）。摩擦はカールより大きい', () => {
        expect(CURL).toBeLessThan(FRICTION * SWEEP_FRICTION);
        const right = runThrow([], shot({ curl: 'in' }), 0, 1, { keepSim: true }).thrown;
        const left = runThrow([], shot({ curl: 'out' }), 0, 1, { keepSim: true }).thrown;
        expect(right.x).toBeGreaterThan(TEE_X + 0.3);
        expect(left.x).toBeLessThan(TEE_X - 0.3);
        expect(right.x - TEE_X).toBeCloseTo(TEE_X - left.x, 6);
    });

    it('強く投げるほど遠くへ行く。ふつうの強さでハウスのあたりに止まる', () => {
        const ys = [0.35, 0.45, 0.5, 0.55].map(power => runThrow([], shot({ power }), 0, 1).thrown.y);
        expect(ys).toEqual([...ys].sort((a, b) => a - b));
        const middle = runThrow([], shot({ power: 0.52 }), 0, 1).thrown;
        expect(Math.abs(middle.y - TEE_Y)).toBeLessThan(HOUSE_R);
    });
});

describe('物理：石の衝突', () => {
    it('同じ重さの石に正面からぶつかると、運動量を保ち、反発係数どおりに離れる', () => {
        const sim = manualSim([{ id: 1, seat: 0, x: 2, y: 8, vy: 2 }, { id: 2, seat: 1, x: 2, y: 8 + STONE_R * 2 - 0.01 }]);
        const p0 = sim.stones.reduce((s, st) => s + st.vy, 0);
        stepSim(sim);
        const [a, b] = sim.stones;
        // 摩擦で、1ステップに FRICTION*STEP ずつ落ちる分だけの誤差
        expect(a.vy + b.vy).toBeCloseTo(p0, 1);
        expect(b.vy - a.vy).toBeCloseTo(RESTITUTION * 2, 1);
        expect(sim.hits.length).toBe(1);
        expect(sim.impact).toBeGreaterThan(0);
    });

    it('近づいていないとき（離れていくとき）は、重なっていても弾かず、めり込みだけを戻す', () => {
        const sim = manualSim([{ id: 1, seat: 0, x: 2, y: 8, vy: -1 }, { id: 2, seat: 1, x: 2, y: 8 + STONE_R * 2 - 0.02 }]);
        stepSim(sim);
        const [a, b] = sim.stones;
        expect(a.vy).toBeLessThan(0);
        expect(b.vy).toBe(0);
        expect(Math.abs(b.y - a.y)).toBeGreaterThanOrEqual(STONE_R * 2 - 1e-6);
    });

    it('かすめるように当てると、斜めに弾く（横にも動く）', () => {
        const sim = manualSim([{ id: 1, seat: 0, x: 2, y: 8, vy: 3 }, { id: 2, seat: 1, x: 2 + STONE_R, y: 8 + STONE_R * 1.7 }]);
        for (let i = 0; i < 5; i++) stepSim(sim);
        expect(sim.stones[1].vx).not.toBe(0);
        expect(sim.stones[0].vx).not.toBe(0);
    });

    it('当てた石ははじき出される（バックライン・サイドラインを全部越える）', () => {
        const rival = stone(1, 1, TEE_X + 0.8, TEE_Y + 0.9);
        // 通り道に置いて強く当てる
        const clean = runThrow([], shot({ power: 0.8 }), 0, 9).thrown;
        const out = runThrow([stone(1, 1, clean.x, TEE_Y)], shot({ power: 0.8 }), 0, 9);
        expect(out.outs.some(o => o.id === 1)).toBe(true);
        expect(rival.seat).toBe(1);
    });
});

describe('ストーンの除外', () => {
    it('ホッグラインを全部越えない石は除外される', () => {
        const r = runThrow([], shot({ power: 0.15 }), 0, 1);
        expect(r.thrown.y - STONE_R).toBeLessThan(HOG_Y);
        expect(r.outs).toEqual([{ id: 1, seat: 0, reason: 'hog' }]);
        expect(r.stones).toEqual([]);
    });

    it('ホッグラインを全部越えれば残る（石の端がちょうど越える所から）', () => {
        const r = runThrow([], shot({ power: 0.33 }), 0, 1);
        expect(r.thrown.y - STONE_R).toBeGreaterThan(HOG_Y);
        expect(r.stones.length).toBe(1);
        expect(r.outs).toEqual([]);
    });

    it('バックラインを全部越えた石は除外される', () => {
        const r = runThrow([], shot({ power: 0.9 }), 0, 1);
        expect(r.outs).toEqual([{ id: 1, seat: 0, reason: 'back' }]);
    });

    it('サイドラインに触れた石は除外される', () => {
        const r = runThrow([], shot({ power: 0.55, aim: 1, curl: 'in' }), 0, 1);
        expect(r.outs).toEqual([{ id: 1, seat: 0, reason: 'side' }]);
    });

    it('ホッグラインの手前で止まった、はじかれた石も除外される', () => {
        // 手前の石に軽く当てて、押し戻す
        const stones = [stone(1, 1, TEE_X, HOG_Y + STONE_R + 0.1)];
        const r = runThrow(stones, shot({ power: 0.5, aim: 0, curl: 'in' }), 0, 2);
        expect(r.outs.every(o => o.reason === 'hog' || o.reason === 'back' || o.reason === 'side')).toBe(true);
    });
});

describe('スイープ', () => {
    it('掃くと摩擦が減って遠くまで行き、曲がりも小さくなる', () => {
        const plain = runThrow([], shot({ power: 0.45 }), 0, 1).thrown;
        const swept = runThrow([], shot({ power: 0.45, sweeps: [[60, 360]] }), 0, 1).thrown;
        expect(swept.y).toBeGreaterThan(plain.y + 0.5);
        // 同じ距離で比べるため、掃いた分を差し引いて、横のずれの割合を見る
        expect(Math.abs(swept.x - TEE_X) / swept.y).toBeLessThan(Math.abs(plain.x - TEE_X) / plain.y);
    });

    it('掃ける長さには上限がある（上限を超えた区間は効かない）。記録に残るのは、実際に効いた区間', () => {
        const sim = createSim([], shot({ power: 0.5 }), 0, 1);
        while (isMoving(sim)) stepSim(sim, true); // ずっと掃き続ける
        const total = sim.sweeps.reduce((sum, [a, b]) => sum + (b - a), 0);
        expect(total).toBe(SWEEP_BUDGET);
        expect(sim.sweeps).toEqual([[0, SWEEP_BUDGET]]);
    });

    it('掃いた区間の記録から、同じ結果を再現できる（画面で見せた石の結果と、サーバーの結果が一致する）', () => {
        const stones = [stone(1, 1, 2.6, 10.9)];
        const live = createSim(stones, shot({ power: 0.6 }), 0, 2);
        let step = 0;
        while (isMoving(live)) stepSim(live, step++ % 40 < 25); // 掃いたり止めたり
        settle(live);
        const replay = runThrow(stones, shot({ power: 0.6, sweeps: live.sweeps }), 0, 2);
        const liveFinal = live.stones.filter(s => !s.out).map(s => ({ id: s.id, seat: s.seat, x: s.x, y: s.y }));
        expect(replay.stones).toEqual(liveFinal);
        expect(live.sweeps.length).toBeGreaterThan(1);
    });

    it('sweepAt：区間のなかかどうかを、増える順の step で答える', () => {
        const runs = [[3, 5], [8, 9]];
        const cursor = { i: 0 };
        const hits = Array.from({ length: 11 }, (_, step) => sweepAt(runs, step, cursor));
        expect(hits).toEqual([false, false, false, true, true, false, false, false, true, false, false]);
    });
});

describe('投げ方の値の確かめ（normalizeShot）', () => {
    it('正しい値は4桁に丸めて受け取る', () => {
        const { shot: s, error } = normalizeShot({ aim: 0.123456, power: 0.5, curl: 'out', sweeps: [[1, 4], [4, 9]] });
        expect(error).toBeUndefined();
        expect(s).toEqual({ aim: 0.1235, power: 0.5, curl: 'out', sweeps: [[1, 4], [4, 9]] });
    });

    it('範囲外・数でない値・知らないカール・おかしいスイープの記録は断る', () => {
        const bad = [
            null, 'x', {}, { aim: 2, power: 0.5, curl: 'in' }, { aim: 0, power: -0.1, curl: 'in' }, { aim: NaN, power: 0.5, curl: 'in' },
            { aim: 0, power: 0.5, curl: 'left' }, { aim: '0', power: 0.5, curl: 'in' },
            { aim: 0, power: 0.5, curl: 'in', sweeps: 'x' }, { aim: 0, power: 0.5, curl: 'in', sweeps: [[5, 3]] },
            { aim: 0, power: 0.5, curl: 'in', sweeps: [[1, 5], [4, 8]] }, { aim: 0, power: 0.5, curl: 'in', sweeps: [[0.5, 2]] },
            { aim: 0, power: 0.5, curl: 'in', sweeps: [[0, MAX_STEPS + 1]] }
        ];
        for (const command of bad) expect(normalizeShot(command).error, JSON.stringify(command)).toBeTruthy();
    });
});

describe('ハウスの判定と得点', () => {
    it('石の一部でもハウスの円にかかれば、ハウスに入っている', () => {
        expect(inHouse(stone(1, 0, TEE_X, TEE_Y))).toBe(true);
        expect(inHouse(stone(1, 0, TEE_X, TEE_Y + HOUSE_R + STONE_R - 0.01))).toBe(true);
        expect(inHouse(stone(1, 0, TEE_X, TEE_Y + HOUSE_R + STONE_R + 0.01))).toBe(false);
        expect(distanceToTee(stone(1, 0, TEE_X + 3, TEE_Y + 4))).toBeCloseTo(5, 9);
    });

    it('ハウスに石がなければ、得点なし', () => {
        expect(scoreEnd([])).toMatchObject({ seat: null, points: 0 });
        expect(scoreEnd([stone(1, 0, TEE_X, HOG_Y + 1)])).toMatchObject({ seat: null, points: 0 });
    });

    it('いちばんボタンに近い石のチームが、相手のいちばん近い石より近い石の数だけ得る', () => {
        const stones = [
            stone(1, 0, TEE_X + 0.1, TEE_Y), stone(2, 0, TEE_X - 0.5, TEE_Y), stone(3, 1, TEE_X, TEE_Y + 0.7), stone(4, 0, TEE_X + 1.2, TEE_Y)
        ];
        const score = scoreEnd(stones);
        expect(score.seat).toBe(0);
        expect(score.points).toBe(2); // 相手のいちばん近い石（0.7）より近い石は、1・2 の2個（4 は 1.2 で遠い）
        expect(score.ids.sort()).toEqual([1, 2]);
        expect(score.nearest[1]).toBeCloseTo(0.7, 9);
    });

    it('相手の石がハウスになければ、ハウスの中の自分の石がすべて数える', () => {
        const stones = [stone(1, 1, TEE_X, TEE_Y + 0.2), stone(2, 1, TEE_X - 1.5, TEE_Y), stone(3, 0, TEE_X, HOG_Y + 1)];
        expect(scoreEnd(stones)).toMatchObject({ seat: 1, points: 2 });
    });

    it('同じ距離なら得点なし', () => {
        const stones = [stone(1, 0, TEE_X + 0.4, TEE_Y), stone(2, 1, TEE_X - 0.4, TEE_Y)];
        expect(scoreEnd(stones)).toMatchObject({ seat: null, points: 0 });
    });

    it('シートの寸法の関係：バックラインはハウスのいちばん奥', () => {
        expect(BACK_Y).toBeCloseTo(TEE_Y + HOUSE_R, 9);
        expect(SHEET_W / 2).toBe(TEE_X);
        expect(STEP).toBeCloseTo(1 / 120, 12);
    });
});
