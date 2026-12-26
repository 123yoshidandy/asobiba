// 連破を画面の外で回す Web Worker。1人終わるごとに知らせる（止めるときは、呼んだ側が terminate する）
import { fightAt, streakOver } from './streak.js';

self.addEventListener('message', (event) => {
    if (event.data?.signal) self.postMessage({ ready: true }); // 動き始めた合図
    const { tactic } = event.data ?? {};
    try {
        const fights = [];
        while (!streakOver(fights)) {
            fights.push(fightAt(tactic, fights.length));
            self.postMessage({ fight: fights[fights.length - 1] });
        }
    } catch (error) {
        self.postMessage({ error: String(error.message ?? error) });
    }
});
