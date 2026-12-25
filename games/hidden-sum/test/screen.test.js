// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('開いた札の窓と結果', () => {
    it('窓を開けたまま次の対局が始まっても、閉じたときに結果を出さない', () => {
        let onClose = null;
        const reveal = { open: true, addEventListener: (type, fn) => { if (type === 'close') onClose = fn; } };
        const original = document.getElementById;
        document.getElementById = () => reveal;
        const ui = Object.assign(Object.create(UI.prototype), { view: { over: true, winners: [0] }, resultShown: false });
        ui.finishGame();
        ui.view = { over: false, winners: null };
        expect(() => onClose()).not.toThrow();
        expect(ui.resultShown).toBe(false);
        document.getElementById = original;
    });
});
