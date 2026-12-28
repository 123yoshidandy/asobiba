// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

const view = (logTotal) => ({ logTotal, current: 0, phase: 'turn', players: [{ cell: 1, ap: 3 }] });

describe('待ったとおすすめの印', () => {
    it('局面が変わったら捨てる（待ったで鍵の同じ別の局面に来ても、前の印が出ない）', () => {
        const ui = Object.create(UI.prototype);
        const at = JSON.stringify([5, 0, 'turn', ['1:3']]);
        ui.hint = { at, command: { type: 'end' } };
        ui.dropStaleHint(view(5));
        expect(ui.hint).not.toBeNull();
        ui.dropStaleHint(view(4)); // 待ったで1手戻った
        expect(ui.hint).toBeNull();
    });
});
