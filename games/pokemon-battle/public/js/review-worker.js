/**
 * ふり返りを、画面とは別のスレッドで調べる
 * 受け取る：{ record, seat }。返す：{ progress }（何度も）と、最後に { result } か { error }
 */

import { analyze } from './review.js';

self.addEventListener('message', ({ data }) => {
    if (data.wantsReady) self.postMessage({ ready: true }); // 読み込めて動ける合図（計算を始める前に返す）
    try {
        const steps = analyze(data.record, data.seat);
        for (;;) {
            const { value, done } = steps.next();
            if (done) return self.postMessage({ result: value });
            self.postMessage({ progress: value });
        }
    } catch (error) {
        self.postMessage({ error: String(error?.message ?? error) });
    }
});
