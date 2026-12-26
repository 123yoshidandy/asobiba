/**
 * 組ごとの対戦を、画面の外で順に流す（総当たりと通信簿で使う）
 * jobs は [a の番号, b の番号, シードの列（省くと総当たりの列）]。1組ごとに onGames（playPair の結果）
 * Worker が動かなければ、画面の側で1組ずつ流す
 */

import { playPair } from './league.js';

export function runJobs(tactics, jobs, onGames, onError) {
    let worker = null;
    let timer = null;
    let count = 0;
    let stopped = false;
    const direct = () => {
        worker?.terminate();
        worker = null;
        const next = () => {
            try {
                const [i, j, seeds] = jobs[count++];
                const games = playPair(tactics[i], tactics[j], seeds);
                if (count < jobs.length) timer = setTimeout(next, 0);
                onGames(games);
            } catch (error) {
                onError(error.message);
            }
        };
        timer = setTimeout(next, 0);
    };
    try {
        worker = new Worker(new URL('./league-worker.js', import.meta.url), { type: 'module' });
        worker.addEventListener('message', ({ data }) => {
            if (stopped) return;
            if (data.error) { onError(data.error); return; }
            count++;
            onGames(data.games);
        });
        worker.addEventListener('error', () => { if (count === 0) direct(); else onError('計算できませんでした'); });
        worker.postMessage({ tactics, jobs });
    } catch {
        direct();
    }
    return { stop: () => { stopped = true; worker?.terminate(); clearTimeout(timer); } };
}
