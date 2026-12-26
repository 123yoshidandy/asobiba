/**
 * ふり返りを始める。Web Worker で調べ、使えなければ画面の側で少しずつ進める
 * 戻り値は、やめる関数
 */

import { analyze } from './review.js';
import { startJob } from './job-thread.js';

const createWorker = () => new Worker(new URL('./review-worker.js', import.meta.url), { type: 'module' });

export function startReview(record, seat, handlers, { create = createWorker, schedule, clock } = {}) {
    return startJob({ create, message: { record, seat }, steps: () => analyze(record, seat) }, handlers, schedule, clock);
}
