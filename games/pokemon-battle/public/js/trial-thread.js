/**
 * 編成を試す計算を始める。戻り値は、やめる関数
 */

import { runTrial, runCompare } from './trial.js';
import { findOrder } from './order.js';
import { findSwap } from './reinforce.js';
import { startJob } from './job-thread.js';

const createWorker = () => new Worker(new URL('./trial-worker.js', import.meta.url), { type: 'module' });

export function startTrial(setup, handlers, { create = createWorker, schedule, clock } = {}) {
    return startJob({ create, message: setup, steps: () => (setup.order ? findOrder(setup) : setup.swapin ? findSwap(setup) : setup.teams ? runCompare(setup) : runTrial(setup)) }, handlers, schedule, clock);
}
