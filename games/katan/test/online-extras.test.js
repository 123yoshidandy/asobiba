import { describe, it, expect, vi, afterEach } from 'vitest';
import { attachOnlineExtras, cpuStepDelayFor, CPU_STEP_DELAY_MS, REALTIME_CPU_STEP_DELAY_MS } from '../public/js/online-extras.js';

// 共通部品のコントローラーのうち、ここが使う部分だけをまねる（on で update を受け、net で lobby・stamp を受ける）
function fakeController({ inRoom = true } = {}) {
    const listeners = { update: [], lobby: [], stamp: [] };
    const controller = {
        view: null,
        lobby: { status: 'playing' },
        pings: 0,
        on: (type, listener) => listeners[type].push(listener),
        net: {
            on: (type, listener) => listeners[type].push(listener),
            isInRoom: () => inRoom,
            ping: () => { controller.pings++; }
        }
    };
    const emit = (type, payload) => listeners[type].forEach(listener => listener(payload));
    return { controller, emit };
}

// リアルタイムモードの初期配置：CPU の席（1）がまだ置いている
const placingView = (placing) => ({
    realtimeSetup: true,
    setup: { placing },
    players: [{ isCPU: false }, { isCPU: true }]
});

describe('online-extras（スタンプと、リアルタイム初期配置の ping）', () => {
    afterEach(() => vi.useRealTimers());

    it('スタンプは、届いた分をそのまま onStamp に渡す', () => {
        const { controller, emit } = fakeController();
        const onStamp = vi.fn();
        attachOnlineExtras(controller, { onStamp });
        emit('stamp', { seat: 1, stamp: '🎉' });
        expect(onStamp).toHaveBeenCalledWith({ seat: 1, stamp: '🎉' });
    });

    it('同じコントローラーには1回だけ足す（再戦で onStart が何度来ても、スタンプが二重に出ない）', () => {
        const { controller, emit } = fakeController();
        const onStamp = vi.fn();
        attachOnlineExtras(controller, { onStamp });
        attachOnlineExtras(controller, { onStamp });
        emit('stamp', { seat: 0, stamp: '👍' });
        expect(onStamp).toHaveBeenCalledTimes(1);
    });

    it('CPU が置いている間だけ、1秒ごとに ping を送り、置き終わったら止める', () => {
        vi.useFakeTimers();
        const { controller, emit } = fakeController();
        attachOnlineExtras(controller, { onStamp: () => {} });
        controller.view = placingView([1]);
        emit('update');
        vi.advanceTimersByTime(3000);
        expect(controller.pings).toBe(3);

        controller.view = placingView([0]); // 人間だけが置いている
        emit('update');
        vi.advanceTimersByTime(3000);
        expect(controller.pings).toBe(3);
    });

    it('ロビーに戻った・部屋を出たあとは、ping を送らない', () => {
        vi.useFakeTimers();
        const { controller, emit } = fakeController();
        attachOnlineExtras(controller, { onStamp: () => {} });
        controller.view = placingView([1]);
        emit('update');
        vi.advanceTimersByTime(1000);
        expect(controller.pings).toBe(1);

        controller.lobby = { status: 'lobby' };
        emit('lobby');
        vi.advanceTimersByTime(3000);
        expect(controller.pings).toBe(1);
    });

    it('CPU の手を見せる間は、リアルタイムモードでは短くする', () => {
        expect(cpuStepDelayFor({ mode: 'classic' })).toBe(CPU_STEP_DELAY_MS);
        expect(cpuStepDelayFor({ mode: 'realtime' })).toBe(REALTIME_CPU_STEP_DELAY_MS);
        expect(cpuStepDelayFor(undefined)).toBe(CPU_STEP_DELAY_MS);
    });
});
