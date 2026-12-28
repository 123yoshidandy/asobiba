// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

describe('待ったとヒントの印', () => {
    it('戻したら、ヒントの印を消す（同じ手数の別の局面で光らないように）', () => {
        vi.stubGlobal('document', { querySelectorAll: () => [] });
        const ui = Object.create(UI.prototype);
        Object.assign(ui, { controller: { undo: () => true }, hint: { ply: 2, to: 'e4' }, selected: 'e2', resultTimer: null });
        ui.undo();
        expect(ui.hint).toBeNull();
        vi.unstubAllGlobals();
    });
});
