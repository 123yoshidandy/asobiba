import { describe, it, expect } from 'vitest';
import { makeView, stillKey } from '../public/js/render.js';
import { W, H } from '../public/js/table.js';

describe('台の向きと座標の変換', () => {
    it.each(['up', 'down', 'left0', 'left1'])('%s：台の座標 → 画面 → 台の座標で元に戻り、台は箱に収まる', (orient) => {
        const view = makeView(orient, 390, 600);
        for (const [x, y] of [[0, 0], [W, H], [300, 500], [120, 800]]) {
            const [px, py] = view.toScreen(x, y);
            expect(px).toBeGreaterThanOrEqual(-0.001); expect(px).toBeLessThanOrEqual(390.001);
            expect(py).toBeGreaterThanOrEqual(-0.001); expect(py).toBeLessThanOrEqual(600.001);
            const [tx, ty] = view.toTable(px, py);
            expect(tx).toBeCloseTo(x, 3); expect(ty).toBeCloseTo(y, 3);
        }
    });
    it('席0のゴール側（y が大きい）は、up では下、left0 では左、down では上', () => {
        expect(makeView('up', 400, 700).toScreen(300, 1000)[1]).toBeGreaterThan(makeView('up', 400, 700).toScreen(300, 0)[1]);
        expect(makeView('left0', 700, 400).toScreen(300, 1000)[0]).toBeLessThan(makeView('left0', 700, 400).toScreen(300, 0)[0]);
        expect(makeView('down', 400, 700).toScreen(300, 1000)[1]).toBeLessThan(makeView('down', 400, 700).toScreen(300, 0)[1]);
    });
});

describe('止まっている間の描き直し', () => {
    const size = { w: 390, h: 700, orient: 'up' };
    const game = { phase: 'play', frame: 100, scores: [1, 0] };

    it('動いている間と、波紋が残る間は、毎回描く', () => {
        expect(stillKey(game, size)).toBeNull();
        expect(stillKey(game, { ...size, held: true, rings: 1 })).toBeNull();
    });

    it('一時停止中と終局後は、同じ目印になる。大きさが変われば描き直す', () => {
        const held = stillKey(game, { ...size, held: true });
        expect(held).toBe(stillKey(game, { ...size, held: true }));
        expect(stillKey(game, { ...size, held: true, w: 700 })).not.toBe(held);
        expect(stillKey({ ...game, phase: 'over' }, size)).not.toBeNull();
    });
});
