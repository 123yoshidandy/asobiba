import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// <script> で読む作りなので、関数だけを取り出して確かめる（画面の部分は呼ばない）
const load = name => readFileSync(new URL(`../public/js/${name}`, import.meta.url), 'utf8');
const { isHintPress } = new Function(`${load('assist.js')}\nreturn { isHintPress };`)();
const { surrenderPress } = new Function('window', `${load('surrender.js')}\nreturn { surrenderPress };`)({ addEventListener() {} });

const hint = { blockIndex: 0, cells: [[0, 0], [0, 1], [1, 0]] };
const board = () => Array.from({ length: 3 }, () => Array(3).fill(null));

describe('おすすめの手が出ている間のタップ', () => {
    it('光っているマスはどれでも、おすすめの位置に置く', () => {
        hint.cells.forEach(([r, c]) => expect(isHintPress(hint, board(), r, c)).toBe(true));
    });

    it('動かすピース自身のマスは対象、ほかのピースのマスは対象にしない（外す）', () => {
        const placed = board();
        placed[0][0] = { blockIndex: 0 };
        placed[0][1] = { blockIndex: 2 };
        expect(isHintPress(hint, placed, 0, 0)).toBe(true);
        expect(isHintPress(hint, placed, 0, 1)).toBe(false);
    });

    it('光っていないマスと、おすすめがないときは対象にしない', () => {
        expect(isHintPress(hint, board(), 2, 2)).toBe(false);
        expect(isHintPress(null, board(), 0, 0)).toBe(false);
    });
});

describe('降参の2回押し', () => {
    it('1回目は確認だけ。450ミリ秒以内は無視し、4秒たつとやり直し', () => {
        expect(surrenderPress(null, 1000)).toBe('arm');
        expect(surrenderPress(1000, 1449)).toBe('ignore');
        expect(surrenderPress(1000, 1450)).toBe('confirm');
        expect(surrenderPress(1000, 4999)).toBe('confirm');
        expect(surrenderPress(1000, 5000)).toBe('arm');
    });
});
