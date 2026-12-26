// 総当たりと通信簿を画面の外で回す Web Worker。1組終わるごとに知らせる（止めるときは、呼んだ側が terminate する）
import { playPair } from './league.js';

self.addEventListener('message', (event) => {
    const { tactics, jobs } = event.data ?? {};
    try {
        for (const [i, j, seeds] of jobs) self.postMessage({ games: playPair(tactics[i], tactics[j], seeds) });
    } catch (error) {
        self.postMessage({ error: String(error.message ?? error) });
    }
});
