// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('操作欄の二度押し', () => {
    it('操作を送った直後の指の click は受けない。キーボードと、間を置いた click は通す', () => {
        const ui = Object.create(UI.prototype);
        const send = vi.fn();
        Object.assign(ui, { controller: { send }, reroll: new Set(), view: { turn: { rolls: 0 } } });
        const roll = { dataset: { act: 'roll' } };
        const stop = { dataset: { act: 'stop' } };
        ui.tapAction(roll, { detail: 1 });
        ui.tapAction(stop, { detail: 2 });
        expect(send).toHaveBeenCalledTimes(1);
        ui.tapAction(stop, { detail: 0 });
        expect(send).toHaveBeenLastCalledWith({ type: 'stop' });
        ui.actGuardUntil = 0;
        ui.tapAction(stop, { detail: 1 });
        expect(send).toHaveBeenCalledTimes(3);
    });
});
