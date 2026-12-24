import { afterEach, describe, expect, it, vi } from 'vitest';

// くわしい設定の箱がないページとして読み込み、持ち時間の移し方だけを確かめる
const load = async (marked) => {
    const clock = { querySelector: () => ({ dataset: {} }) };
    const body = { append: vi.fn() };
    const box = { querySelector: () => body };
    vi.stubGlobal('document', {
        querySelector: (selector) => (selector.includes('[data-move-clock]') ? (marked ? box : null) : clock),
        querySelectorAll: () => []
    });
    vi.resetModules();
    await import('../src/more-settings.js');
    return { clock, body };
};

afterEach(() => vi.unstubAllGlobals());

describe('持ち時間の選択', () => {
    it('data-move-clock があれば、くわしい設定の中へ移す', async () => {
        const { clock, body } = await load(true);
        expect(body.append).toHaveBeenCalledWith(clock);
    });

    it('なければ、置かれた場所のままにする', async () => {
        const { body } = await load(false);
        expect(body.append).not.toHaveBeenCalled();
    });
});
