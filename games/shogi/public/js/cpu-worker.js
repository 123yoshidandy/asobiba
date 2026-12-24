/**
 * CPU の読みを画面と別のスレッドで動かす（Web Worker）
 * 受け取る：{ id, saved: { players, options, commands }, level }。記録から局面を作り直して手を決める
 * 返す：{ id, command }（指せる手がなければ command は null）か、{ id, error }
 * 終局のあとの分かれ目は { id, turning }。返す：{ id, result }
 * 持ち時間は options.clock と記録の ms から再現されるので、画面のスレッドと同じ残りの時間で読みを打ち切る
 */

import Game from './game.js';
import { decide } from './cpu-player.js';
import { judgeAt } from './turning-judge.js';

self.addEventListener('message', ({ data }) => {
    const { id, saved, level, turning } = data;
    try {
        if (turning) return self.postMessage({ id, result: judgeAt(turning) });
        const game = Game.replay(saved.players, saved.options, saved.commands);
        self.postMessage({ id, command: decide(game, level) });
    } catch (error) {
        self.postMessage({ id, error: String(error?.message ?? error) });
    }
});
