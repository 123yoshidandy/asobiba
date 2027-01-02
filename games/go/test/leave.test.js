import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

const handlers = {};
window.addEventListener = (type, handler) => { (handlers[type] ??= []).push(handler); };
document.hidden = false;
globalThis.ResizeObserver ??= class { observe() {} };
const emit = (type) => (handlers[type] ?? []).forEach(handler => handler({}));

describe('窓が見えたまま操作がほかに移ったとき（blur）', () => {
    it('持ち時間を使い、人がいる対局だけ止めて、戻ったら（focus）再開する', () => {
        const app = new UI();
        const play = (clockSeat, cpu) => {
            app.controller = { pause: vi.fn(), resume: vi.fn(), game: { clockSeat: () => clockSeat, players: cpu.map(isCPU => ({ isCPU })) } };
            emit('blur');
            return app.controller;
        };
        const timed = play(0, [false, true]);
        expect(timed.pause).toHaveBeenCalledTimes(1);
        emit('focus');
        expect(timed.resume).toHaveBeenCalledTimes(1);
        expect(play(null, [false, true]).pause).not.toHaveBeenCalled(); // 持ち時間なし
        expect(play(0, [true, true]).pause).not.toHaveBeenCalled();     // CPU どうし
    });
});
