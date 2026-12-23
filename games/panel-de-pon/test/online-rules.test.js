import { describe, it, expect } from 'vitest';
import { shouldResendLose, canAbort, ABORT_WAIT_MS } from '../public/js/online-rules.js';

describe('負けの送り直し', () => {
    it('同じ対戦が続いている間だけ送る', () => {
        expect(shouldResendLose(2, { status: 'playing', matchId: 2 })).toBe(true);
        expect(shouldResendLose(2, { status: 'playing', matchId: 3 })).toBe(false);
        expect(shouldResendLose(2, { status: 'ended', matchId: 2 })).toBe(false);
        expect(shouldResendLose(null, { status: 'playing', matchId: 2 })).toBe(false);
    });
});

describe('対戦をやめられるとき', () => {
    it('相手が一定の時間切れたままのときだけ', () => {
        const me = { connected: true };
        const gone = { connected: false, disconnectedAt: 1000 };
        expect(canAbort([me, gone], 0, 1000 + ABORT_WAIT_MS)).toBe(true);
        expect(canAbort([me, gone], 0, 1000 + ABORT_WAIT_MS - 1)).toBe(false);
        expect(canAbort([me, { connected: true }], 0, 10 ** 9)).toBe(false);
    });
});
