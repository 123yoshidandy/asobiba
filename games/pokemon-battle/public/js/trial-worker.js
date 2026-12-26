/**
 * 編成を試す対戦を、画面とは別のスレッドで回す
 * 受け取る：{ team, control, level, gym?, games, base }。返す：{ progress }（1試合ごと）と、最後に { result } か { error }
 */

import { runTrial } from './trial.js';

self.addEventListener('message', ({ data }) => {
    try {
        const steps = runTrial(data);
        for (;;) {
            const { value, done } = steps.next();
            if (done) return self.postMessage({ result: value });
            if (value) self.postMessage({ progress: value });
        }
    } catch (error) {
        self.postMessage({ error: String(error?.message ?? error) });
    }
});
