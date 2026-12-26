/**
 * 裏のスレッド（cpu-worker.js）で CPU の手を決める。作った対戦は持ち続けて、次からは増えた操作だけを進める
 *   ・長い対戦でも、毎手、記録の最初から作り直さない
 *   ・CPU が覚えている判断の写し（選択の答えを先読みするのに使う）が、画面の側で打つときと同じになる
 */

import Game from './game.js';
import { runCpuStep } from './cpu-player.js';

export function createCpuFollower() {
    let kept = null; // { key, game }

    // saved の記録まで進んだ対戦。持っている対戦の続きでなければ、作り直す
    const follow = ({ players, options, commands }) => {
        const key = JSON.stringify([players, options]);
        const done = kept?.key === key ? kept.game.commands.length : -1;
        const continues = done >= 0 && done <= commands.length
            && (done === 0 || JSON.stringify(kept.game.commands[done - 1]) === JSON.stringify(commands[done - 1]))
            && commands.slice(done).every(({ playerId, ...command }) => kept.game.applyCommand(playerId, command));
        if (!continues) kept = { key, game: Game.replay(players, options, commands) };
        return kept.game;
    };

    // 打つ手の記録（{ playerId, ...command }）。打てなければ null
    return function think(saved) {
        try {
            const game = follow(saved);
            const before = game.commands.length;
            runCpuStep(game);
            return game.commands.length > before ? game.commands.at(-1) : null;
        } catch (error) {
            console.error(error);
            kept = null;
            return null;
        }
    };
}
