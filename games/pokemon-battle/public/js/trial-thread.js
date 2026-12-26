/**
 * 編成を試す計算を始める。戻り値は、やめる関数
 */

import { runTrial } from './trial.js';
import { startJob } from './job-thread.js';

const createWorker = () => new Worker(new URL('./trial-worker.js', import.meta.url), { type: 'module' });

export function startTrial(setup, handlers, { create = createWorker, schedule } = {}) {
    return startJob({ create, message: setup, steps: () => runTrial(setup) }, handlers, schedule);
}
