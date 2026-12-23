import { describe, it, expect } from 'vitest';
import { hasEffectSpot, endWarning, publicLogs, lastMove, newNotices, tieText } from '../public/js/notes.js';
import { sheetOf } from './helpers.js';

const logs = [
    { n: 1, text: '第1手：1と公園', head: true },
    { n: 2, text: 'P2：上の通りに1番（公園）', head: false },
    { n: 3, text: '最初の都市計画の達成で、カードを切り直しました', head: true },
    { n: 4, text: '第2手：2と公園', head: true },
    { n: 5, text: 'P2：上の通りに2番（公園）', head: false }
];

describe('画面の知らせ', () => {
    it('空の紙には、ビスを建てる場所がない', () => {
        expect(hasEffectSpot(sheetOf(), 'bis')).toBe(false);
        expect(hasEffectSpot(sheetOf(), 'surveyor')).toBe(true);
    });

    it('次へで失うものを知らせる', () => {
        expect(endWarning([0], true)).toBe('都市計画を達成・効果を使用せずに次へ？');
        expect(endWarning([], false)).toBe('');
    });

    it('この手でほかの人が書いた内容は、手が終わるまで出さない', () => {
        expect(publicLogs(logs, false).map(l => l.n)).toEqual([1, 2, 3, 4]);
        expect(publicLogs(logs, true)).toHaveLength(5);
        expect(lastMove(publicLogs(logs, false), 'P2')).toBe('上の通りに1番（公園）');
    });

    it('切り直しなどの知らせだけを拾う', () => {
        expect(newNotices(logs, 1)).toEqual(['最初の都市計画の達成で、カードを切り直しました']);
        expect(newNotices(logs, 3)).toEqual([]);
    });

    it('同点の決め手', () => {
        const p = (total, estateCounts) => ({ score: { total, estateCounts } });
        expect(tieText([p(50, [2, 2, 2, 0, 0, 0]), p(50, [4, 0, 0, 0, 0, 0])], [0])).toBe('同点のため、完成した家並みの数で決定（6対4）');
        expect(tieText([p(50, [1, 0, 0, 0, 0, 0]), p(50, [0, 1, 0, 0, 0, 0])], [0])).toBe('同点のため、1軒の家並みの数で決定（1対0）');
        expect(tieText([p(50, [1, 0, 0, 0, 0, 0]), p(40, [0, 1, 0, 0, 0, 0])], [0])).toBe('');
    });
});
