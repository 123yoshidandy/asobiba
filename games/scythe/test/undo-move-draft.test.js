// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';

vi.stubGlobal('location', { search: '' }); // ui.js が読み込みのときに使う
const { default: UI } = await import('../public/js/ui.js');

describe('移動の下書きの「1つ戻す」', () => {
    it('ユニットを選びかけているときは選びかけだけを消し、もう一度で決めた移動を戻す', () => {
        const ui = Object.create(UI.prototype);
        const move = { unit: 1, to: 'a', workers: [], carry: false };
        Object.assign(ui, { sel: { moves: [move], selected: 2 }, render: () => {} });
        ui.undoMoveDraft();
        expect(ui.sel.selected).toBeNull();
        expect(ui.sel.moves).toEqual([move]);
        ui.undoMoveDraft();
        expect(ui.sel.moves).toEqual([]);
    });
});
