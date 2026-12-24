// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('続けて遊ぶ', () => {
    it('前の対局で開いていた「目を選ぶ」とおすすめの印を持ち越さない', () => {
        const ui = Object.create(UI.prototype);
        const controller = { isOnline: true, getView: () => ({ events: [], logs: [], rolled: null }) };
        Object.assign(ui, { controller, picking: true, hintCommand: { type: 'pick', value: 3 }, render() {}, afterRender() {} });
        ui.begin(controller);
        expect(ui.picking).toBe(false);
        expect(ui.hintCommand).toBeNull();
    });
});
