// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('おすすめの印', () => {
    it('次の対戦を始めると、前の対戦の印を残さない', () => {
        const ui = Object.create(UI.prototype);
        Object.assign(ui, { hintAction: 'joker', render() {}, myTurn: () => false });
        ui.beginGame({ getView: () => ({ events: [] }) });
        expect(ui.hintAction).toBeNull();
    });
});
