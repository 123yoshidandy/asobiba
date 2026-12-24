// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

const why = (winner, you, { isCPU = true, isOnline = false } = {}) => {
    const parts = {};
    vi.stubGlobal('document', { querySelector: s => (parts[s] ??= { showModal: () => {} }) });
    const view = { over: true, winner, you, firstSeat: 0, players: [{ name: 'たろう', isCPU: false }, { name: 'はなこ', isCPU }] };
    const ui = Object.assign(Object.create(UI.prototype), { controller: { isOnline }, view });
    ui.showResult();
    return parts['#result-text'].innerHTML;
};

describe('結果の窓の理由', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('動けなくなった側の名前を入れる', () => {
        expect(why(1, 0)).toContain('あなたは飛べる石がなくなった');
        expect(why(0, 0)).toContain('はなこは飛べる石がなくなった');
        expect(why(0, 0, { isCPU: false })).toContain('はなこは飛べる石がなくなった');
        expect(why(1, null, { isCPU: false, isOnline: true })).toContain('たろうは飛べる石がなくなった');
    });
});
