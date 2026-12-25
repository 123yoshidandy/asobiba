// 分かれ目のつなぎ：次に要る手の点を受け取ってから、調べを進める
import { describe, expect, it } from 'vitest';
import { createTurningFeed } from '../src/turning-feed.js';

describe('分かれ目のつなぎ', () => {
    it('点を受け取ってから進め、reset で忘れる', async () => {
        const feed = createTurningFeed(async (ply) => ply * 10, { delay: 0 });
        feed.use([{ ply: 1 }, { ply: 2 }]);
        await new Promise((resolve) => feed.schedule(resolve));
        expect(feed.judge({ ply: 1 })).toBe(10);
        feed.reset();
        expect(feed.judge({ ply: 1 })).toBe(null);
    });
});
