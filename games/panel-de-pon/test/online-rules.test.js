import { describe, it, expect } from 'vitest';
import { shouldResendLose } from '../public/js/online-rules.js';

describe('負けの送り直し', () => {
    it('同じ対戦が続いている間だけ送る', () => {
        expect(shouldResendLose(2, { status: 'playing', matchId: 2 })).toBe(true);
        expect(shouldResendLose(2, { status: 'playing', matchId: 3 })).toBe(false);
        expect(shouldResendLose(2, { status: 'ended', matchId: 2 })).toBe(false);
        expect(shouldResendLose(null, { status: 'playing', matchId: 2 })).toBe(false);
    });
});
