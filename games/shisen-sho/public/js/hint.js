/**
 * ヒント（suggest）と、操作の説明の文。DOM に触れない
 */

import { KIND_NAMES, legalPairs, findPath, turnsOf, replay, shufflesLeft } from './game.js';
import { solve } from './solver.js';

/**
 * 今の局面で、次に消すペアをすすめる。返り値：{ kind, command, undo }
 *   'solver'：並べ替えなしで消し切れる手順を見つけた。その最初の1手
 *   'guess'：手順が決まらなかった（調べる上限まで）。つなげられるペアのうち、よさそうな1つ
 *   'lost'：すべて調べて、並べ替えなしでは消し切れない（消せるペアはあるので、command はよさそうな1つ）
 *   'dead'：今、消せるペアがない。undo は、何手戻せば消し切れる局面に戻るか（分からなければ null）
 *   'none'：上がっている
 */
export function suggest(game, { maxNodes, deadline } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const result = solve(game, { maxNodes, deadline });
    if (result.status === 'solved') return { kind: 'solver', command: result.commands[0], undo: null };
    if (result.status === 'dead') return { kind: 'dead', command: null, undo: undoCountToSolvable(game) };
    const pair = legalPairs(game)[0];
    return { kind: result.status === 'unsolvable' ? 'lost' : 'guess', command: { type: 'remove', a: pair.a, b: pair.b }, undo: undoCountToSolvable(game) };
}

/**
 * 何手戻せば、並べ替えなしで消し切れる局面に戻るか（記録がなければ、または見つからなければ null）
 * 戻す手の数え方は、画面の「元に戻す」と同じ（並べ替えも1手）
 */
export function undoCountToSolvable(game, { limit = 40, maxNodes = 4000 } = {}) {
    const commands = game.commands;
    for (let back = 1; back <= Math.min(limit, commands.length); back++) {
        const before = replay({ seed: game.seed, size: game.size, maxShuffles: game.maxShuffles, commands: commands.slice(0, commands.length - back) });
        if (solve(before, { maxNodes }).status === 'solved') return back;
    }
    return null;
}

// 1つの操作を説明する文（game はその操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'shuffle') return `牌を並べ替えた（残り${Math.max(0, shufflesLeft(game) - 1)}回）`;
    const name = KIND_NAMES[game.tiles[command.a]];
    const path = findPath(game, command.a, command.b);
    const turns = path ? turnsOf(path) : null;
    const shape = turns === null ? '' : turns === 0 ? '（まっすぐ）' : `（${turns}回曲がる）`;
    return `${name}を消した${shape}`;
}
