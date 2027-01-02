// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { resultTitle } from '../public/js/ui.js';

const ranking = (...ranks) => ranks.map((rank, seat) => ({ seat, rank }));

describe('結果の見出し', () => {
    it('一部の人だけの同点は引き分けにしない', () => {
        const partial = ranking(1, 1, 3);
        expect(resultTitle(partial[0], partial)).toBe('あなたは同点で1位');
        expect(resultTitle(partial[2], partial)).toBe('あなたの負け');
        const all = ranking(1, 1, 1);
        expect(resultTitle(all[0], all)).toBe('引き分け');
        expect(resultTitle(undefined, all)).toBe('結果');
    });
});
