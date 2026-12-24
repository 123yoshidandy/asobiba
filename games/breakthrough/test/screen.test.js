// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('遊び方の目的', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('自分がどちらの色でも正しい向きを書く', () => {
        const body = { insertAdjacentHTML: () => {} };
        vi.stubGlobal('document', { querySelector: () => body });
        Object.create(UI.prototype).renderHelp();
        expect(body.innerHTML).toContain('目指すのは画面の上の端');
        expect(body.innerHTML).toContain('2人で1台のときは、橙は上の端、紫は下の端');
    });
});
