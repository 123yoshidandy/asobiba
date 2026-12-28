// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';

vi.stubGlobal('location', { search: '' }); // ui.js が読み込みのときに使う
const { default: UI } = await import('../public/js/ui.js');

describe('引く札の「戻す」', () => {
    it('山札、表の札の順に選んだら、表の札から戻す', () => {
        const ui = Object.create(UI.prototype);
        Object.assign(ui, { sel: {}, view: { deckCount: 10 }, myDecision: () => ({ kind: 'draw', n: 2 }), render: () => {} });
        ui.onDeck();
        ui.onTray({ target: { closest: () => ({ dataset: { tray: '1' } }) } });
        ui.undoDraw();
        expect(ui.sel.tray).toEqual([]);
        expect(ui.sel.deck).toBe(1);
        ui.undoDraw();
        expect(ui.sel.deck).toBe(0);
    });
});
