import { describe, expect, it } from 'vitest';
import { checkStage, decodeStage, encodeStage } from '../public/js/custom-stage.js';

describe('面を作る', () => {
    const open = ['#####', '#@$.#', '#   #', '#   #', '#####'];

    it('文字にして戻すと同じ面になる。おかしな文字は読まない', () => {
        expect(decodeStage(encodeStage(open))).toEqual(open);
        expect(decodeStage('SK.5x5.abc')).toBeNull();
        expect(decodeStage('')).toBeNull();
    });

    it('解ける面だけを通す', () => {
        expect(checkStage(open).ok).toBe(true);
        expect(checkStage(['#####', '#$ .#', '# @ #', '#   #', '#####']).ok).toBe(false);
    });
});
