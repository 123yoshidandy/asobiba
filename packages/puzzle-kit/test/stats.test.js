import { describe, expect, it } from 'vitest';
import { emptyStats, normalizeStats, recordOnline } from '../client/js/stats.js';

describe('オンラインの記録', () => {
    it('同じ対戦は1回だけ数える（結果の画面で読み直しても増えない）。覚えは保存を読み直しても残る', () => {
        const stats = emptyStats();
        recordOnline(stats, 1, '3:1000');
        const reloaded = normalizeStats(JSON.parse(JSON.stringify(stats)));
        recordOnline(reloaded, 1, '3:1000');
        expect(reloaded.online).toEqual({ played: 1, wins: 1, last: '3:1000' });
        recordOnline(reloaded, 2, '4:2000');
        expect(reloaded.online).toEqual({ played: 2, wins: 1, last: '4:2000' });
    });

    it('前の版の保存（覚えなし）もそのまま読める', () => {
        expect(normalizeStats({ online: { played: 5, wins: 2 } }).online).toEqual({ played: 5, wins: 2 });
    });
});
