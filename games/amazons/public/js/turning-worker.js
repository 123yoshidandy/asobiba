// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 分かれ目の点数付けを、画面とは別の流れ（Web Worker）で行う
 * 受け取る：{ id, turning }。返す：{ id, result } か { id, error }
 */

import { judgeAt } from './turning-judge.js';

self.addEventListener('message', ({ data }) => {
    const { id, turning } = data ?? {};
    try {
        self.postMessage({ id, result: judgeAt(turning) });
    } catch (error) {
        self.postMessage({ id, error: String(error?.message ?? error) });
    }
});
