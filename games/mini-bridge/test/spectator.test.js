// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

const open = (you, phase) => Object.assign(Object.create(UI.prototype), {
    controller: { getView: () => ({ you, phase, events: [{ seq: 2, type: 'handEnd' }] }) },
    lastSeq: 1, queue: [{ seq: 1 }], timer: null, paused: true,
    recordLocalResult: vi.fn(), pump: vi.fn(), fromView: view => view, render: vi.fn(), afterIdle: vi.fn()
});

afterEach(() => vi.unstubAllGlobals());

describe('観戦者の再生', () => {
    it('対局が終わったら、回の結果の窓を閉じて結果まで進む', () => {
        const dialog = { open: true, close: vi.fn() };
        vi.stubGlobal('document', { querySelector: () => dialog });
        const ui = open(null, 'end');
        ui.onUpdate();
        expect(dialog.close).toHaveBeenCalled();
        expect(ui.paused).toBe(false);
        expect(ui.queue).toEqual([]);
        expect(ui.afterIdle).toHaveBeenCalled();
    });

    it('席のある人は、回の結果の窓を閉じるまで止まる', () => {
        const ui = open(0, 'end');
        ui.onUpdate();
        expect(ui.paused).toBe(true);
        expect(ui.queue).toHaveLength(2);
        expect(ui.afterIdle).not.toHaveBeenCalled();
    });
});
