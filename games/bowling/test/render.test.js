import { describe, it, expect } from 'vitest';
import { sceneFromFrames, pinsFromMask, cameraTarget } from '../public/js/render.js';
import { scoreTableHtml } from '../public/js/scoreboard.js';
import { scoreGame } from '../public/js/scoring.js';
import { recordThrow, ALL_STANDING, STAND, ABSENT, LYING, GONE, PIN_COUNT, LANE_L, solveAngle } from '../public/js/physics.js';

describe('レーンの描画の部品', () => {
    it('立っているピンの印から、10 本の場面を作る（倒れたピンは置かない）', () => {
        const pins = pinsFromMask(0b101);
        expect(pins.length).toBe(PIN_COUNT);
        expect(pins.map(p => p.state).slice(0, 4)).toEqual([STAND, ABSENT, STAND, ABSENT]);
    });

    it('記録した刻みの間は、ボールの位置を補い、倒れた瞬間のピンは飛ばさない', () => {
        const params = { x: 0.2, angle: solveAngle({ x: 0.2, power: 0.62, target: 0.076 }), power: 0.62, hook: 0 };
        const { frames } = recordThrow({ standing: ALL_STANDING, params, noise: 5 });
        const a = sceneFromFrames(frames, 10);
        const b = sceneFromFrames(frames, 11);
        const mid = sceneFromFrames(frames, 10.5);
        expect(mid.ball.y).toBeCloseTo((a.ball.y + b.ball.y) / 2, 9);
        // 範囲の外でも壊れない
        expect(sceneFromFrames(frames, -5).ball.y).toBe(frames[0][1]);
        expect(sceneFromFrames(frames, 1e9).pins.every(p => [STAND, LYING, GONE, ABSENT].includes(p.state))).toBe(true);
        // 最後の刻みのピンは、止まっている（置かれたまま、または倒れた）
        const last = sceneFromFrames(frames, frames.length - 1);
        expect(last.pins.filter(p => p.state === STAND || p.state === LYING || p.state === GONE).length).toBe(PIN_COUNT);
    });

    it('カメラは、ボールがピンの手前に来るまでレーン全体を見せ、近づくと寄る（0〜1）', () => {
        expect(cameraTarget(0)).toBe(0);
        expect(cameraTarget(5)).toBe(0);
        expect(cameraTarget(LANE_L)).toBe(1);
        expect(cameraTarget(12)).toBeGreaterThan(0);
        expect(cameraTarget(12)).toBeLessThan(1);
    });

    it('得点表：名前はエスケープし、今の人に ▶、勝者に ★、今のフレームに印を付ける', () => {
        const players = [
            { name: '<b>あお</b>', ...scoreGame([10, 7, 3]) },
            { name: 'CPU', ...scoreGame([5, 4]) }
        ];
        const html = scoreTableHtml(players, { current: 1, frame: 0, seat: 0, winners: [0] });
        expect(html).not.toContain('<b>あお</b>');
        expect(html).toContain('&lt;b&gt;あお&lt;/b&gt;');
        expect(html).toContain('★');
        expect(html).toContain('▶');
        expect(html).toContain('fr cur');
        // 10 フレーム分の欄と合計がある
        expect((html.match(/role="cell"><span class="marks"/g) ?? []).length).toBe(20);
    });
});
