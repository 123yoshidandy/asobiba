// 総当たりを画面の外で回す Web Worker。1組終わるごとに知らせる（止めるときは、呼んだ側が terminate する）
import { pairsOf, playPair } from './league.js';

self.addEventListener('message', (event) => {
    const { tactics } = event.data ?? {};
    try {
        for (const [i, j] of pairsOf(tactics.length)) self.postMessage({ games: playPair(tactics[i], tactics[j]) });
    } catch (error) {
        self.postMessage({ error: String(error.message ?? error) });
    }
});
