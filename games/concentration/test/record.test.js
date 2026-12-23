// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('勝敗の記録', () => {
    it('終局のビューを受け取ったら、結果の窓を待たずに記録する', () => {
        const view = { phase: 'end', events: [] };
        const recorded = [];
        // 再生は始めない（timer があると pump を呼ばない）
        const ui = Object.assign(Object.create(UI.prototype), {
            controller: { getView: () => view }, lastSeq: 0, queue: [], timer: 1, paused: false,
            recordLocalResult: v => recorded.push(v)
        });
        ui.onUpdate();
        expect(recorded).toEqual([view]);
    });
});
