// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * CPU の手とヒントを、画面とは別のスレッドで決める（Web Worker）
 * 受け取る：{ id, saved（game.persist() の形）, hint（ヒントのときの席） }
 * 返す：{ id, entry }。entry は、打った手の記録（打てなければ null）。ヒントのときは、おすすめの手
 * 記録から同じ対局を作り直し、画面の側と同じ runCpuStep・suggest で決めるので、答えは変わらない
 */

import Game from './game.js';
import { runCpuStep, suggest } from './cpu-player.js';

self.addEventListener('message', ({ data }) => {
    const { id, saved, hint } = data ?? {};
    let entry = null;
    try {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        if (hint !== undefined) {
            entry = suggest(game, hint);
        } else {
            const before = game.commands.length;
            runCpuStep(game);
            if (game.commands.length > before) entry = game.commands.at(-1);
        }
    } catch (error) {
        console.error(error);
    }
    self.postMessage({ id, entry });
});
