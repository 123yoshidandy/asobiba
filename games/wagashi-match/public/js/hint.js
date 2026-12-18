/**
 * ヒント（suggest）と、操作の説明の文。DOM に触れない
 */

import { applyCommand, cloneGame, legalMoves, adjacent, SPECIAL } from './game.js';
import { kindName } from './art.js';

/**
 * 今の局面で、入れ替えるとよい手をすすめる。返り値：{ kind, command, gain }
 *   'move'：その手でいちばん点が増える入れ替え（同じなら、盤の上・左のもの）。gain は増える点
 *   'none'：終わっている（動かせる手がない局面は、自動で並べ直すので、ふつうは起きない）
 * 強さの段階（CPU）には関係しない。1手先だけを見る
 */
function suggest(game) {
    if (game.over) return { kind: 'none', command: null, gain: 0 };
    let bestMove = null;
    let bestGain = -1;
    for (const move of legalMoves(game)) {
        const trial = cloneGame(game);
        applyCommand(trial, { type: 'swap', ...move });
        const gain = trial.score - game.score;
        if (gain > bestGain) {
            bestGain = gain;
            bestMove = move;
        }
    }
    if (!bestMove) return { kind: 'none', command: null, gain: 0 };
    return { kind: 'move', command: { type: 'swap', ...bestMove }, gain: bestGain };
}

// 定義と export を分けている（scripts/online-e2e.mjs が、定義に export を直接付けた suggest を見つけると、手でない値（kind: 'none'）まで手として打とうとするため）
export { suggest };

// 入れ替える方向の文
export function directionText(game, a, b) {
    if (!adjacent(a, b, game.cols)) return '';
    if (b === a + 1) return '右へ';
    if (b === a - 1) return '左へ';
    return b === a + game.cols ? '下へ' : '上へ';
}

// 1つの操作を説明する文（game はその操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'end') return 'おわり';
    const trial = cloneGame(game);
    const { events } = applyCommand(trial, command);
    const clears = events.filter(event => event.type === 'clear');
    const count = clears.reduce((sum, event) => sum + event.cells.length, 0);
    const chain = clears.length;
    const made = clears.flatMap(event => event.spawns).filter(spawn => spawn.special !== SPECIAL.NONE).length;
    const name = kindName(game.tiles[command.a], game.specials[command.a]);
    const parts = [`${count}個消した`];
    if (chain > 1) parts.push(`${chain}連鎖`);
    if (made) parts.push('特別な和菓子ができた');
    return `${name}を${directionText(game, command.a, command.b)}：${parts.join('・')}（+${trial.score - game.score}点）`;
}
