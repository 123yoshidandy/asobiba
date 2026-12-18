import { describe, it, expect } from 'vitest';
import { fitMessage, SOFT_LIMIT_BYTES, HARD_LIMIT_BYTES } from '../server/message-size.js';

const event = (seq, bytes = 2000) => ({ seq, type: 'move', state: { pad: 'x'.repeat(bytes) } });
const stateMessage = (events, extra = {}) => ({ type: 'state', version: 3, view: { you: 0, logs: ['a'], events, ...extra } });
const size = (message) => Buffer.byteLength(JSON.stringify(message));

describe('fitMessage（1メッセージの大きさを収める）', () => {
    it('上限より小さければ、同じものをそのまま返す', () => {
        const message = stateMessage([event(1), event(2)]);
        const result = fitMessage(message);
        expect(result.shrunk).toBe(false);
        expect(result.message).toBe(message);
    });

    it('大きすぎるビューは、出来事の新しい側だけを残して収める（ほかの項目は変えない）', () => {
        const events = Array.from({ length: 200 }, (_, i) => event(i + 1));
        const message = stateMessage(events);
        expect(size(message)).toBeGreaterThan(HARD_LIMIT_BYTES);
        const result = fitMessage(message);
        expect(result.shrunk).toBe(true);
        expect(size(result.message)).toBeLessThanOrEqual(SOFT_LIMIT_BYTES);
        const kept = result.message.view.events;
        expect(kept.length).toBeGreaterThan(10);
        expect(kept.at(-1).seq).toBe(200); // 最新の出来事は必ず残る
        expect(kept.map(e => e.seq)).toEqual(events.slice(-kept.length).map(e => e.seq)); // 連続した新しい側
        expect(result.message.view.logs).toEqual(['a']);
        expect(result.message.version).toBe(3);
        expect(message.view.events).toHaveLength(200); // 元のメッセージは書き換えない
    });

    it('出来事が1件でも収まらないなら、1件に縮めて、収まらないことが bytes で分かる', () => {
        const result = fitMessage(stateMessage([event(1, 150_000), event(2, 150_000)]));
        expect(result.message.view.events.map(e => e.seq)).toEqual([2]);
        expect(result.bytes).toBeGreaterThan(SOFT_LIMIT_BYTES);
    });

    it('state 以外・events のないメッセージは、大きくても触らない', () => {
        const big = { type: 'lobby', pad: 'x'.repeat(200_000) };
        expect(fitMessage(big).message).toBe(big);
        const noEvents = { type: 'state', view: { pad: 'x'.repeat(200_000) } };
        expect(fitMessage(noEvents).shrunk).toBe(false);
    });
});
