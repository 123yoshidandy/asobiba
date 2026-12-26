/**
 * 編成を試す対戦を、画面とは別のスレッドで回す
 * 受け取る：{ team, control, level, gym?, games, base }（まとめて比べるときは teams、並び順を探すときは { order: true, team, control, gym }、1匹の入れ替えは { swapin: true, team, control, gym }）。返す：{ progress }（1試合ごと）と、最後に { result } か { error }
 */

import { runTrial, runCompare } from './trial.js';
import { findOrder } from './order.js';
import { findSwap } from './reinforce.js';

self.addEventListener('message', ({ data }) => {
    if (data.wantsReady) self.postMessage({ ready: true }); // 読み込めて動ける合図（計算を始める前に返す）
    try {
        const steps = data.order ? findOrder(data) : data.swapin ? findSwap(data) : data.teams ? runCompare(data) : runTrial(data);
        for (;;) {
            const { value, done } = steps.next();
            if (done) return self.postMessage({ result: value });
            if (value) self.postMessage({ progress: value });
        }
    } catch (error) {
        self.postMessage({ error: String(error?.message ?? error) });
    }
});
