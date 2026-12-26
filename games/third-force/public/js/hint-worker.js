// ヒントと「試す」を画面の外で回す Web Worker（重い計算で画面を止めない）
import { advise, advisePair, trial } from './cpu-suggest.js';

self.addEventListener('message', (event) => {
    if (event.data?.signal) self.postMessage({ ready: true }); // 動き始めた合図
    const { id, type, tactic, opponent, seeds, condition } = event.data ?? {};
    try {
        if (type === 'advise' || type === 'pair') {
            // 途中経過は5戦ごとに返す。やめるときは、画面の側がこの Worker を止める
            const steps = (type === 'pair' ? advisePair : advise)(tactic, opponent, condition);
            let next = steps.next();
            while (!next.done) {
                if (next.value.done % 5 === 0) self.postMessage({ id, progress: next.value });
                next = steps.next();
            }
            self.postMessage({ id, result: next.value });
            return;
        }
        self.postMessage({ id, result: trial(tactic, opponent, seeds) });
    } catch (error) {
        self.postMessage({ id, error: String(error.message ?? error) });
    }
});
