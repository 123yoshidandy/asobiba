// 直している間に、面の並びが変わったとき（別のタブで消したなど）
import { describe, it, expect } from 'vitest';
import { putStage } from '../public/js/custom-stage.js';

const item = (code) => ({ code, best: [1, 1] });

describe('面を直して保存する', () => {
    it('前の面が消えて番号がずれても、直した面だけを置き換える。直した面が消えていれば足す', () => {
        const moved = putStage([item('B'), item('C')], 'B2', 'B');
        expect(moved.list.map(s => s.code)).toEqual(['B2', 'C']);
        const gone = putStage([item('A'), item('C')], 'B2', 'B');
        expect(gone.list.map(s => s.code)).toEqual(['A', 'C', 'B2']);
    });
});
