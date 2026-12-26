/**
 * ルールのヒントを、画面とは別のスレッドで探す
 * 受け取る：{ team, level, gym? }。返す：{ progress }（何度も）と、最後に { result } か { error }
 */

import { advise } from './advice.js';

self.addEventListener('message', ({ data }) => {
    try {
        const steps = advise(data);
        for (;;) {
            const { value, done } = steps.next();
            if (done) return self.postMessage({ result: value });
            self.postMessage({ progress: value });
        }
    } catch (error) {
        self.postMessage({ error: String(error?.message ?? error) });
    }
});
