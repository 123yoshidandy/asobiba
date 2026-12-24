// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('結果の窓を閉じたあと', () => {
    it('操作の欄に「結果」と「もう一度」を出し、次の対局では消える', () => {
        const actions = { innerHTML: '' };
        const { querySelector, querySelectorAll } = document;
        document.querySelector = selector => (selector === '#actions' ? actions : {});
        document.querySelectorAll = () => [];
        const controller = {};
        const ui = Object.assign(Object.create(UI.prototype), { view: { phase: 'end', you: 0 }, controller, lookedAt: controller, hint: null });
        ui.renderActions();
        expect(actions.innerHTML).toContain('data-end="result"');
        expect(actions.innerHTML).toContain('data-end="again"');
        ui.view = { phase: 'play', you: 0, turn: 0, guesses: 0 };
        ui.renderActions();
        expect(ui.lookedAt).toBe(null);
        expect(actions.innerHTML).toContain('data-guess="high"');
        Object.assign(document, { querySelector, querySelectorAll });
    });
});
