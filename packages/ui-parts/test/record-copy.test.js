// 棋譜のコピー：文がなければ欄ごと隠し、クリップボードが使えなければ文字を出して選ぶ
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showRecordCopy } from '../src/record-copy.js';

const boxOf = () => {
    const button = {};
    const area = {};
    return { button, area, querySelector: (selector) => (selector === 'button' ? button : area) };
};

afterEach(() => vi.unstubAllGlobals());

describe('棋譜のコピー', () => {
    it('文がなければ、欄を隠す', () => {
        const box = boxOf();
        showRecordCopy(box, null);
        expect(box.hidden).toBe(true);
    });

    it('押すとコピーする', async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const box = boxOf();
        showRecordCopy(box, '1. e4');
        await box.button.onclick();
        expect(writeText).toHaveBeenCalledWith('1. e4');
        expect(box.button.textContent).toBe('コピーしました');
        expect(box.area.hidden).toBe(true);
    });

    it('クリップボードが使えなければ、文字を出して選ぶ', async () => {
        const selectAllChildren = vi.fn();
        vi.stubGlobal('navigator', {});
        vi.stubGlobal('getSelection', () => ({ selectAllChildren }));
        const box = boxOf();
        showRecordCopy(box, '1. e4');
        await box.button.onclick();
        expect(box.area.hidden).toBe(false);
        expect(selectAllChildren).toHaveBeenCalledWith(box.area);
    });
});
