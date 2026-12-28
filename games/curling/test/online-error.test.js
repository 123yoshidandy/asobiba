// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('投げる操作が届かなかったとき', () => {
    const held = (awaitingResponse) => ({ phase: 'hold', liveId: 3, controller: { isOnline: true, awaitingResponse } });

    it('返事待ちでなく出来事もなければ、投げられる状態に戻す', () => {
        const ui = held(false);
        UI.prototype.releaseLostThrow.call(ui, []);
        expect([ui.phase, ui.liveId]).toEqual(['idle', null]);
    });

    it('返事を待つ間は戻さない', () => {
        const ui = held(true);
        UI.prototype.releaseLostThrow.call(ui, []);
        expect(ui.phase).toBe('hold');
    });
});
