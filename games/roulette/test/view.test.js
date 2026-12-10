import { describe, it, expect } from 'vitest';
import { betNumbers, isBetKey, POCKETS } from '../public/js/game.js';
import { tableHtml, marksOf, fmt } from '../public/js/table-view.js';
import { spinFrame } from '../public/js/wheel-view.js';
import { pocketAngle, STEP, BALL, wheelSvg } from '../public/js/art.js';
import { statsHtml, numberFacts } from '../public/js/stats-view.js';

const keysIn = (html) => [...html.matchAll(/data-bet="([^"]+)"/g)].map(m => m[1]);

describe('ベットの盤', () => {
    it('置ける場所が、盤のどこにも漏れなく・重なりなく出る（ストレート37・スプリット60・ストリート12・コーナー22・ライン11・コラム3・ダズン3・外側6）', () => {
        const keys = keysIn(tableHtml());
        expect(keys.every(isBetKey)).toBe(true);
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys).toHaveLength(37 + 60 + 12 + 22 + 11 + 3 + 3 + 6);
    });

    it('置いたチップは、その場所に額で出る。額は 1000 から k で省く', () => {
        const html = tableHtml({ marks: marksOf([{ key: 'n:17', amount: 50 }, { key: 'red', amount: 1500 }, { key: 's:1-2', amount: 5, hit: true }]) });
        expect(html).toContain('>50</i>');
        expect(html).toContain('>1.5k</i>');
        expect(html).toContain('mk c5 won');
        expect(fmt(999)).toBe('999');
        expect(fmt(2000)).toBe('2k');
    });

    it('遊び方の図用に、行を切り出せる。切り出した盤の置き場所も正しい', () => {
        const html = tableHtml({ rows: [0, 4] });
        expect(html).toContain('part');
        const keys = keysIn(html);
        expect(keys.every(isBetKey)).toBe(true);
        expect(keys).not.toContain('doz:1');
        expect(keys).toContain('n:12');
        expect(keys).not.toContain('n:13');
    });
});

describe('円盤と玉の動き', () => {
    it('終わりには、玉は出た目のポケットの位置（円盤から見た角度）で止まり、半径はポケットの位置', () => {
        for (const n of POCKETS) {
            const end = spinFrame(1, n);
            expect(((end.phi % 360) + 360) % 360).toBeCloseTo(pocketAngle(n) % 360, 5);
            expect(end.r).toBeCloseTo(BALL.pocket, 5);
            expect(end.scale).toBeCloseTo(1, 5);
        }
    });

    it('はじめは外の溝を回り、だんだん内側へ寄る。円盤は減速して止まる', () => {
        const rs = [0, 0.3, 0.5, 0.7, 0.9, 1].map(u => spinFrame(u, 17).r);
        expect(rs[0]).toBeCloseTo(BALL.track, 5);
        expect(rs[3]).toBeLessThan(rs[0]);
        const wheel = [0, 0.25, 0.5, 0.75, 1].map(u => spinFrame(u, 17).wheel);
        const steps = wheel.slice(1).map((w, i) => w - wheel[i]);
        steps.forEach((s, i) => { if (i > 0) expect(s).toBeLessThan(steps[i - 1]); });
    });

    it('玉は何度か跳ねて落ち着く（ポケットの縁に当たる回数が数えられる）', () => {
        const bounces = Array.from({ length: 201 }, (_, i) => spinFrame(i / 200, 5).bounces);
        expect(Math.max(...bounces)).toBeGreaterThanOrEqual(3);
        expect(bounces.every((b, i) => i === 0 || b >= bounces[i - 1])).toBe(true);
    });

    it('円盤の絵：37マスの番号。玉を指定すると、そのポケットに玉がある', () => {
        const svg = wheelSvg({ ball: 17 });
        expect((svg.match(/class="w-num"/g) ?? [])).toHaveLength(37);
        expect(STEP).toBeCloseTo(360 / 37, 6);
        expect(svg).toContain('class="w-ball"');
    });
});

describe('統計と出た目の説明', () => {
    it('回っていないときは案内を、回ったあとは数字ごとのグラフと割合を出す', () => {
        expect(statsHtml({ counts: Array(37).fill(0), history: [], spins: 0 })).toContain('まだ玉が回っていません');
        const counts = Array(37).fill(0);
        [0, 17, 17, 5].forEach(n => { counts[n]++; });
        const html = statsHtml({ counts, history: [0, 17, 17, 5], spins: 4 });
        expect(html).toContain('<svg class="st-bars"');
        expect(html).toContain('出た目（4回）');
        expect(html).toContain('17：2回');
    });

    it('出た目の説明：色・偶奇・ハイロー・ダズン・コラム。0 は外側がすべて外れ', () => {
        expect(numberFacts(17)).toBe('黒・奇数・ロー・ダズン2・コラム2');
        expect(numberFacts(36)).toBe('赤・偶数・ハイ・ダズン3・コラム3');
        expect(numberFacts(0)).toContain('外れ');
        expect(betNumbers('n:17')).toEqual([17]);
    });
});
