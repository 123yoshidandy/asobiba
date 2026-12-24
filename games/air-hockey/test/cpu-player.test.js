import { describe, it, expect } from 'vitest';
import { normalizeLevel, planTarget, suggest } from '../public/js/cpu-player.js';
import { createGame, step } from '../public/js/game.js';
import { play } from '../scripts/cpu-match.mjs';
import { malletRange, FP } from '../public/js/table.js';

describe('CPU', () => {
    it('強さの id：3つのほかと古い id を読み替える（知らない値は normal）', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('novice')).toBe('easy');
        expect([undefined, null, 3, 'x', 'toString'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal', 'normal']);
    });
    it('目標位置は、自分の側の範囲に収まる', () => {
        const g = createGame([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 4 });
        for (let i = 0; i < 2000; i++) {
            step(g);
            for (const seat of [0, 1]) {
                const t = planTarget(g, seat);
                const r = malletRange(seat);
                expect(t.tx).toBeGreaterThanOrEqual(r.minX); expect(t.tx).toBeLessThanOrEqual(r.maxX);
                expect(t.ty).toBeGreaterThanOrEqual(r.minY); expect(t.ty).toBeLessThanOrEqual(r.maxY);
            }
        }
    });
    it('suggest：操作の形で返し、終わった試合では null', () => {
        const g = createGame([{ name: 'a' }, { name: 'b' }], { seed: 4 });
        const s = suggest(g, 0);
        expect(s.type).toBe('move');
        expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
        g.phase = 'over';
        expect(suggest(g, 0)).toBeNull();
    });
    it('つよい > ふつう > やさしい（シード付きの少数の試合）', () => {
        const wins = (hi, lo) => {
            let n = 0;
            for (let i = 0; i < 3; i++) {
                if (play(hi, lo, 100 + i, 7).winner === 0) n++;
                if (play(lo, hi, 200 + i, 7).winner === 1) n++;
            }
            return n;
        };
        expect(wins('normal', 'easy')).toBeGreaterThanOrEqual(5);
        expect(wins('strong', 'normal')).toBeGreaterThanOrEqual(5);
    }, 60000);
    it('ふつう・つよいは、動かない相手との試合で、自分のゴールにほとんど入れない', () => {
        for (const level of ['normal', 'strong']) {
            let lost = 0;
            for (let i = 0; i < 20; i++) {
                const g = createGame([{ name: 'a' }, { name: 'b', isCPU: true, level }], { seed: 1000 + i, points: 7 });
                while (g.phase !== 'over' && g.frame < 36000) step(g);
                expect(g.winner).toBe(1);
                lost += g.scores[0];
            }
            expect(lost / 20).toBeLessThan(1);
        }
    }, 60000);
    it('CPU 同士の試合は、止まらずに終わる', () => {
        const r = play('normal', 'normal', 7, 5);
        expect(r.winner).not.toBeNull();
        expect(FP).toBe(1024);
    });
});
