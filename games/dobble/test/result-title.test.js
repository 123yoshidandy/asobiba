import { describe, it, expect } from 'vitest';
import { resultTitle } from '../public/js/result-title.js';

const players = [{ name: 'あ' }, { name: 'い' }, { name: 'う' }];

describe('結果の見出し', () => {
    it('一部の人だけの同点は引き分けにしない', () => {
        expect(resultTitle([0, 1], 0, players)).toBe('同点で1位');
        expect(resultTitle([0, 1, 2], 0, players)).toBe('引き分け');
        expect(resultTitle([0], 0, players)).toBe('あなたの勝ち');
        expect(resultTitle([1, 2], 0, players)).toBe('い・うの勝ち（同点）');
    });
});
