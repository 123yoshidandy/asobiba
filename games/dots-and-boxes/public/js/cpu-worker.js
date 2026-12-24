/**
 * CPU の手を、画面とは別のスレッドで決める（Web Worker）
 * 受け取る：{ id, saved（game.persist() の形）, level }。返す：{ id, entry（打った手の記録。打てなければ null） }
 * 記録から同じ対局を作り直し、画面の側と同じ runCpuStep で打つので、手は変わらない
 */

import Game from './game.js';
import { runCpuStep, PROFILES } from './cpu-player.js';

self.addEventListener('message', ({ data }) => {
    const { id, saved, level } = data ?? {};
    let entry = null;
    try {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        const before = game.commands.length;
        runCpuStep(game, game.current, PROFILES[level]);
        if (game.commands.length > before) entry = game.commands.at(-1);
    } catch (error) {
        console.error(error);
    }
    self.postMessage({ id, entry });
});
