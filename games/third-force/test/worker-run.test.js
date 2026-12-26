import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runInWorker, READY_MS } from '../public/js/worker-run.js';
import { runJobs } from '../public/js/league-run.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

// 返事は、テストから send で送る
function fakeWorker() {
    const listeners = {};
    return {
        sent: [],
        terminated: false,
        addEventListener(type, fn) { listeners[type] = fn; },
        postMessage(message) { this.sent.push(message); },
        terminate() { this.terminated = true; },
        send(data) { listeners.message({ data }); },
        error() { listeners.error({}); }
    };
}

function start(worker = fakeWorker()) {
    const got = [];
    let fails = 0;
    const stop = runInWorker(() => worker, { id: 1 }, { onData: (data) => got.push(data), onFail: () => { fails++; } });
    return { worker, got, stop, fails: () => fails };
}

describe('Worker に頼む仕事', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('黙ったまま始まらないときは、止めて画面の側に任せる。遅れた返事は使わない', () => {
        const job = start();
        expect(job.worker.sent).toEqual([{ id: 1, signal: true }]);
        vi.advanceTimersByTime(READY_MS - 1);
        expect(job.fails()).toBe(0);
        vi.advanceTimersByTime(1);
        expect(job.fails()).toBe(1);
        expect(job.worker.terminated).toBe(true);
        job.worker.send({ result: 1 });
        job.worker.error();
        expect(job.got).toEqual([]);
        expect(job.fails()).toBe(1);
    });

    it('合図のあとは、長く黙っても打ち切らない', () => {
        const job = start();
        job.worker.send({ ready: true });
        vi.advanceTimersByTime(READY_MS * 10);
        expect(job.fails()).toBe(0);
        job.worker.send({ result: 1 });
        expect(job.got).toEqual([{ result: 1 }]);
    });

    it('合図を返さない前の版の Worker でも、返事が届けば打ち切らない', () => {
        const job = start();
        job.worker.send({ progress: 1 });
        vi.advanceTimersByTime(READY_MS * 2);
        expect(job.fails()).toBe(0);
        expect(job.got).toEqual([{ progress: 1 }]);
    });

    it('止めたあとは、画面の側に切り替えず、時計も残さない', () => {
        const job = start();
        job.stop();
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(READY_MS * 2);
        expect(job.fails()).toBe(0);
    });

    it('作れない・エラーのときは、すぐに画面の側に任せる', () => {
        let fails = 0;
        runInWorker(() => { throw new Error('no worker'); }, {}, { onData: () => {}, onFail: () => { fails++; } });
        const job = start();
        job.worker.error();
        expect(fails).toBe(1);
        expect(job.fails()).toBe(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('総当たりと通信簿は、黙る Worker でも結果が出る。止めれば何も出ない', () => {
        const tactics = [BUILTIN.sample, BUILTIN.random];
        const results = [];
        const silent = fakeWorker();
        runJobs(tactics, [[0, 1, [1]]], (games) => results.push(games), () => {}, () => silent);
        vi.advanceTimersByTime(READY_MS);
        vi.runAllTimers();
        expect(results).toHaveLength(1);
        expect(silent.terminated).toBe(true);

        const stopped = runJobs(tactics, [[0, 1, [1]]], (games) => results.push(games), () => {}, () => fakeWorker());
        stopped.stop();
        vi.runAllTimers();
        expect(results).toHaveLength(1);
    });
});
