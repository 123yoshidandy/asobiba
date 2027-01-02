// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { resultTitle } from '../public/js/ui.js';

const players = [{ name: 'あ' }, { name: 'い' }, { name: 'う' }];
const view = (winners) => ({ winners, players, you: 0, hotseat: false });

describe('結果の見出し', () => {
    it('一部の人だけの同点は引き分けにしない', () => {
        expect(resultTitle(view([0, 1]))).toBe('同点で1位');
        expect(resultTitle(view([1, 2]))).toBe('い・うの勝ち');
        expect(resultTitle(view([0, 1, 2]))).toBe('引き分け');
        expect(resultTitle(view([0]))).toBe('あなたの勝ち');
        expect(resultTitle(view([2]))).toBe('うの勝ち');
    });
});
