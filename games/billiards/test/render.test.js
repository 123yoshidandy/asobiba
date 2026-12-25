import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TableRenderer } from '../public/js/render.js';
import Game from '../public/js/game.js';
import { TABLE_W, TABLE_H, R, POCKETS } from '../public/js/physics.js';
import { RAIL } from '../public/js/art.js';

// 呼ばれた描画を calls に残すだけの canvas
function fakeCanvas(width, height) {
    const calls = [];
    const ctx = new Proxy({}, {
        get(object, name) {
            if (name in object) return object[name];
            return (...args) => {
                calls.push([name, ...args]);
                return { addColorStop() {} };
            };
        }
    });
    return { clientWidth: width, clientHeight: height, calls, getContext: () => ctx };
}

const SIZES = [['縦長', 360, 640], ['横長', 800, 400], ['小さい画面', 200, 260]];
const of = (canvas, name) => canvas.calls.filter(([called]) => called === name).map(([, ...args]) => args);
const ballsOf = (variant) => new Game([{ name: 'a' }, { name: 'b' }], { seed: 1, variant }).state.balls.map(({ id, x, y }) => ({ id, x, y }));
const at = (b) => [b.x, b.y];

beforeEach(() => vi.stubGlobal('window', { devicePixelRatio: 2 }));
afterEach(() => vi.unstubAllGlobals());

describe('台の置き方と押した所', () => {
    it.each(SIZES)('%s：台の四隅が画面に収まり、横長なら台を横に倒す', (_, width, height) => {
        const renderer = new TableRenderer(fakeCanvas(width, height));
        expect(renderer.landscape).toBe(width > height);
        for (const x of [-RAIL, TABLE_W + RAIL]) {
            for (const y of [-RAIL, TABLE_H + RAIL]) {
                const p = renderer.toScreen(x, y);
                expect(p.x).toBeGreaterThanOrEqual(-0.001);
                expect(p.x).toBeLessThanOrEqual(width + 0.001);
                expect(p.y).toBeGreaterThanOrEqual(-0.001);
                expect(p.y).toBeLessThanOrEqual(height + 0.001);
            }
        }
    });

    it('画面の上の点は、同じ盤の点に戻る（縦横どちらでも）', () => {
        for (const [, width, height] of SIZES) {
            const renderer = new TableRenderer(fakeCanvas(width, height));
            for (const [x, y] of [[0, 0], [TABLE_W, TABLE_H], [30, 200]]) {
                const p = renderer.toScreen(x, y);
                const back = renderer.fromScreen(p.x, p.y);
                expect(back.x).toBeCloseTo(x, 6);
                expect(back.y).toBeCloseTo(y, 6);
            }
        }
    });

    it('大きさが変わったときだけ、描画面を画素密度に合わせて作り直す', () => {
        const canvas = fakeCanvas(360, 640);
        const renderer = new TableRenderer(canvas);
        expect([canvas.width, canvas.height]).toEqual([720, 1280]);
        expect(renderer.resize()).toBe(false);
        canvas.clientWidth = 0;
        canvas.clientHeight = 0;
        expect(renderer.resize()).toBe(true);
        expect([canvas.width, canvas.height]).toEqual([1, 1]);
    });
});

describe('球と補助線の描画', () => {
    it.each([['ナインボール', 'nine', 10], ['エイトボール', 'eight', 16], ['スヌーカー', 'snooker', 13]])(
        '%s：すべての球を局面の位置に描く', (_, variant, count) => {
            const canvas = fakeCanvas(360, 640);
            const balls = ballsOf(variant);
            new TableRenderer(canvas).draw({ balls, aim: null, placing: null, snooker: variant === 'snooker' });
            expect(balls).toHaveLength(count);
            expect(of(canvas, 'translate')).toEqual(balls.map(at));
        });

    it('球がひとつもなくても、台とポケットは描く', () => {
        const canvas = fakeCanvas(360, 640);
        new TableRenderer(canvas).draw({ balls: [], aim: { dx: 0, dy: -1, power: 50, assist: true, stick: true }, placing: 'free' });
        expect(of(canvas, 'translate')).toEqual([]);
        const holes = of(canvas, 'arc').filter(([, , r]) => POCKETS.some(P => P.r * 0.9 === r));
        expect(holes.map(([x, y]) => [x, y])).toEqual(POCKETS.map(P => [P.x, P.y]));
    });

    it('狙いの先に球があれば当たる位置を残し、拡大鏡でもう一度描く', () => {
        const canvas = fakeCanvas(360, 640);
        const aim = { dx: 0, dy: -1, power: 80, assist: true, stick: true };
        const balls = [{ id: 0, x: 60, y: 200 }, { id: 1, x: 60, y: 100 }];
        new TableRenderer(canvas).draw({ balls, aim, targets: [1], placing: null });
        expect(aim.target.kind).toBe('ball');
        expect(aim.target.ball).toBe(1);
        expect(aim.target.y).toBeCloseTo(100 + 2 * R, 3);
        expect(of(canvas, 'translate')).toEqual([...balls.map(at), ...balls.map(at)]);
        expect(of(canvas, 'clip').length).toBeGreaterThan(balls.length * 2);
    });

    it('狙いの先がクッションでも、置く場面と助言の印があっても落ちない', () => {
        const canvas = fakeCanvas(800, 400);
        const aim = { dx: 1, dy: 0, power: 10, assist: true, stick: false };
        new TableRenderer(canvas).draw({
            balls: [{ id: 0, x: 60, y: 200 }, { id: 9, x: 20, y: 20, scale: 0.5, alpha: 0.3 }],
            aim, placing: 'kitchen', cueOk: false, hint: { ball: 9, pocket: 0 }, time: 1, shake: { x: 2, y: 1 }
        });
        expect(aim.target.kind).not.toBe('ball');
        expect(aim.target.x).toBeCloseTo(TABLE_W - R, 3);
    });
});
