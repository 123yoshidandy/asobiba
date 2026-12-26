/**
 * CPU の手を、画面とは別のスレッドで決める（Web Worker。相手は cpu-thread.js）
 * 受け取る：{ id, saved: { players, options, commands } } / 返す：{ id, entry }（打てなければ null）
 */

import { createCpuFollower } from './cpu-follow.js';

const think = createCpuFollower();

self.addEventListener('message', ({ data }) => {
    const { id, saved } = data ?? {};
    self.postMessage({ id, entry: think(saved) });
});
