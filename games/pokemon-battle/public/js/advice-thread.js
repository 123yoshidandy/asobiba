/**
 * ルールのヒントを探し始める。戻り値は、やめる関数
 */

import { advise } from './advice.js';
import { startJob } from './job-thread.js';

const createWorker = () => new Worker(new URL('./advice-worker.js', import.meta.url), { type: 'module' });

export function startAdvice(setup, handlers, { create = createWorker, schedule, clock } = {}) {
    return startJob({ create, message: setup, steps: () => advise(setup) }, handlers, schedule, clock);
}
