/**
 * ふり返りを始める。Web Worker で調べ、使えなければ画面の側で少しずつ進める
 * 戻り値は、やめる関数
 */

import { analyze } from './review.js';

const createWorker = () => new Worker(new URL('./review-worker.js', import.meta.url), { type: 'module' });

export function startReview(record, seat, { onProgress, onDone, onError }, { create = createWorker, schedule = (fn) => setTimeout(fn, 0) } = {}) {
    let stopped = false;
    let worker = null;
    const close = () => {
        worker?.terminate();
        worker = null;
    };

    // 画面の側：1手調べるごとに、画面に順番を返す
    const here = () => {
        const steps = analyze(record, seat);
        const tick = () => {
            if (stopped) return;
            let next;
            try {
                next = steps.next();
            } catch (error) {
                console.error(error);
                onError();
                return;
            }
            if (next.done) return onDone(next.value);
            onProgress(next.value);
            schedule(tick);
        };
        schedule(tick);
    };

    const fallback = () => {
        close();
        if (!stopped) here();
    };

    try {
        worker = create();
        worker.addEventListener('message', ({ data }) => {
            if (stopped) return;
            if (data.progress) return onProgress(data.progress);
            if (!data.result) return fallback();
            close();
            onDone(data.result);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            fallback();
        });
        worker.postMessage({ record, seat });
    } catch {
        fallback();
    }

    return () => {
        stopped = true;
        close();
    };
}
