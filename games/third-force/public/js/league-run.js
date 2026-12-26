/**
 * 組ごとの対戦を、画面の外で順に流す（総当たりと通信簿で使う）
 * jobs は [a の番号, b の番号, シードの列（省くと総当たりの列）]。1組ごとに onGames（playPair の結果）
 * Worker が動かなければ（エラー・黙ったまま始まらない）、画面の側で1組ずつ流す
 */

import { playPair } from './league.js';
import { runInWorker } from './worker-run.js';

const createWorker = () => new Worker(new URL('./league-worker.js', import.meta.url), { type: 'module' });

export function runJobs(tactics, jobs, onGames, onError, create = createWorker) {
    let timer = null;
    let count = 0;
    let stopped = false;
    const direct = () => {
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
    const stopWorker = runInWorker(create, { tactics, jobs }, {
        onData: (data, end) => {
            if (stopped) return;
            if (data.error) { end(); onError(data.error); return; }
            if (++count >= jobs.length) end();
            onGames(data.games);
        },
        onFail: () => { if (count === 0) direct(); else onError('計算できませんでした'); }
    });
    return { stop: () => { stopped = true; stopWorker(); clearTimeout(timer); } };
}
