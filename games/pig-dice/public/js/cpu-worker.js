/**
 * CPU の手とヒントを、画面とは別のスレッドで決める（Web Worker）
 * 受け取る：{ id, saved（game.persist() の形）, level, hint（ヒントのときの席） }
 * 用意：{ id, warm: { variant, target } }。つよいが使う勝つ確率の表を、手番が来る前に作っておく
 * 返す：{ id, entry }。entry は、打った手の記録（打てなければ null）。ヒントのときは、おすすめの手
 * 記録から同じ対局を作り直し、画面の側と同じ runCpuStep・suggest で決めるので、答えは変わらない
 */

import Game from './game.js';
import { runCpuStep, suggest, solve, PROFILES, cpuActors } from './cpu-player.js';

self.addEventListener('message', ({ data }) => {
    const { id, saved, level, hint, warm } = data ?? {};
    let entry = null;
    try {
        if (warm) {
            solve(warm.variant, warm.target);
            self.postMessage({ id, entry: null });
            return;
        }
        const game = Game.replay(saved.players, saved.options, saved.commands);
        if (hint !== undefined) {
            entry = suggest(game, hint);
        } else {
            const before = game.commands.length;
            runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
            if (game.commands.length > before) entry = game.commands.at(-1);
        }
    } catch (error) {
        console.error(error);
    }
    self.postMessage({ id, entry });
});
