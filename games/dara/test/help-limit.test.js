// 遊び方に、引き分けになる手数を書く
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { MAX_QUIET } from '../public/js/game.js';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

describe('遊び方の「終わり」', () => {
    it('引き分けになる手数を出す', () => {
        const body = { innerHTML: '', insertAdjacentHTML: () => {} }; // 後者は時計の部品が足す説明で使う
        vi.stubGlobal('document', { querySelector: () => body });
        UI.prototype.renderHelp.call({});
        vi.unstubAllGlobals();
        expect(body.innerHTML).toContain(`両者あわせて${MAX_QUIET}手続いたとき`);
    });
});
