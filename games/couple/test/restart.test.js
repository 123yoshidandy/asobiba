// 先に読み込む（ui.js が使う document の代わりを置く）
import { describe, it, expect, vi } from 'vitest';
import { testSoloRestart } from '../../../packages/test-kit/solo-restart.js';
import UI, { EMPTY_GUARD_MS } from '../public/js/ui.js';
import { normalizeStats } from '../public/js/stats.js';

testSoloRestart({
    UI,
    normalizeStats,
    row: s => s.normal // 難しさの指定がなければ「ふつう」
});

describe('札を取ったマスの二度押し', () => {
    it('取った直後は、今の札を置かない。少し待てば置ける', () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        const played = [];
        const game = { won: false, field: new Array(48).fill(null), stock: [0], commands: [] };
        const ui = { game, selected: null, emptiedAt: new Map([[5, 1000]]), play: command => (played.push(command), true) };
        now.mockReturnValue(1000 + EMPTY_GUARD_MS - 1);
        UI.prototype.tapEmpty.call(ui, 5);
        expect(played).toEqual([]);
        UI.prototype.tapEmpty.call(ui, 6); // ほかの空きには置ける
        now.mockReturnValue(1000 + EMPTY_GUARD_MS);
        UI.prototype.tapEmpty.call(ui, 5);
        expect(played).toEqual([{ type: 'place', cell: 6 }, { type: 'place', cell: 5 }]);
        now.mockRestore();
    });
});
