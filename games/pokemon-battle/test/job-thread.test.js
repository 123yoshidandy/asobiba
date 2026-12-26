import { describe, it, expect } from 'vitest';
import { startJob, READY_WAIT_MS } from '../public/js/job-thread.js';

// 時計と Worker を手で動かす
function setup() {
    const timers = new Map();
    let id = 0;
    const clock = { set: (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, clear: (n) => timers.delete(n) };
    const listeners = {};
    const worker = { sent: null, ended: false, addEventListener: (type, fn) => { listeners[type] = fn; }, postMessage(m) { this.sent = m; }, terminate() { this.ended = true; } };
    const queue = [], seen = [];
    function* steps() {
        yield 'ここで';
        return 'ここの結果';
    }
    const stop = startJob({ create: () => worker, message: { a: 1 }, steps },
        { onProgress: (p) => seen.push(p), onDone: (r) => seen.push(r), onError: () => seen.push('error') },
        (fn) => queue.push(fn), clock);
    return {
        worker, timers, seen, stop,
        say: (data) => listeners.message({ data }),
        fail: () => listeners.error({}),
        timeUp: () => [...timers].forEach(([n, t]) => { timers.delete(n); t.fn(); }),
        drain: () => { while (queue.length) queue.shift()(); }
    };
}

describe('裏の計算の切り替え', () => {
    it('黙ったままなら、時間がたつと画面の側で計算する。あとから届いた返事は使わない', () => {
        const job = setup();
        expect(job.worker.sent).toEqual({ a: 1, wantsReady: true });
        expect([...job.timers.values()].map(t => t.ms)).toEqual([READY_WAIT_MS]);
        job.timeUp();
        expect(job.worker.ended).toBe(true);
        job.say({ result: '遅い返事' });
        job.fail();
        job.drain();
        expect(job.seen).toEqual(['ここで', 'ここの結果']);
    });

    it('合図のあとは、長く黙っていても切り替えない', () => {
        const job = setup();
        job.say({ ready: true });
        expect(job.timers.size).toBe(0);
        job.drain();
        expect(job.seen).toEqual([]);
        job.say({ result: 'できた' });
        expect(job.seen).toEqual(['できた']);
    });

    it('合図を返さない前の版の Worker は、経過を合図とみなす', () => {
        const job = setup();
        job.say({ progress: '1つめ' });
        expect(job.timers.size).toBe(0);
        job.say({ result: 'できた' });
        job.drain();
        expect(job.seen).toEqual(['1つめ', 'できた']);
    });

    it('止めたあとは時計が残らず、切り替わらない', () => {
        const job = setup();
        job.stop();
        expect(job.timers.size).toBe(0);
        job.drain();
        expect(job.seen).toEqual([]);
    });
});
