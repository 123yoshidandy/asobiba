import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import { judgeAt, THRESHOLD } from '../public/js/turning-judge.js';
import { createTurningFeed } from '../public/js/turning-feed.js';

const info = (startFen, uci, extra = {}) => ({ startFen, uci, goal: 'standard', fog: false, drops: false, double: false, ...extra });

describe('分かれ目', () => {
    it('1手詰めを逃した手は、勝ちを逃した手になる。結果は毎回同じ', () => {
        const position = info('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['a1a2']);
        const result = judgeAt(position, 0);
        expect(result).toMatchObject({ seat: 0, from: 'a1', to: 'a8' });
        expect(result.bestScore).toBeGreaterThan(50000);
        expect(judgeAt(position, 0)).toEqual(result);
        const analysis = createAnalysis({ steps: [{ ply: 0 }, { ply: 1 }], judge: () => result, threshold: THRESHOLD });
        while (analysis.step());
        expect(analysis.marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
    });

    it('霧の対局は、終局のあとに王を取れた手を分かれ目にする', () => {
        const result = judgeAt(info('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1', ['g1g2'], { fog: true }), 0);
        expect(result).toMatchObject({ from: 'e1', to: 'e8' });
        expect(result.bestScore).toBeGreaterThan(50000);
        expect(result.score).toBeLessThan(result.bestScore);
    });

    it('別のスレッドの答えを待ってから、調べを1手ずつ進める', async () => {
        const asked = [];
        const feed = createTurningFeed((ply) => {
            asked.push(ply);
            return Promise.resolve({ seat: 0, bestScore: 0, score: 0 });
        }, { delay: 0 });
        const steps = feed.use([{ ply: 0 }, { ply: 1 }, { ply: 2 }]);
        const analysis = createAnalysis({ steps, judge: feed.judge, threshold: THRESHOLD });
        await new Promise((resolve) => {
            const tick = () => (analysis.step() ? feed.schedule(tick) : resolve());
            feed.schedule(tick);
        });
        expect(asked).toEqual([0, 1]);
        expect(analysis.marks).toEqual([]);
    });
});
