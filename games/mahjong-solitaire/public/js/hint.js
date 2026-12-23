/**
 * ヒント（suggest）と、操作の説明の文。DOM に触れない
 */

import { KIND_NAMES, legalPairs, replay, shufflesLeft } from './game.js';
import { solve } from './solver.js';

const UNDO_MIN_MS = 500; // 手戻しの数を調べる時間の下限

/**
 * 今の局面で、次に取るペアをすすめる。返り値：{ kind, command, undo }
 *   'solver'：並べ替えなしで消し切れる手順を見つけた。その最初の1手
 *   'guess'：手順が決まらなかった（調べる上限まで）。取れるペアのうち、よさそうな1つ
 *   undo（何手戻せば消し切れる局面に戻るか）は、'lost'・'dead' のときだけ調べる
 *   'lost'：すべて調べて、並べ替えなしでは消し切れない（取れるペアはあるので、command はよさそうな1つ）
 *   'dead'：今、取れるペアがない。undo は、何手戻せば消し切れる局面に戻るか（分からなければ null）
 *   'none'：上がっている
 */
export function suggest(game, { maxNodes, deadline } = {}) {
    if (game.won) return { kind: 'none', command: null, undo: null };
    const result = solve(game, { maxNodes, deadline });
    if (result.status === 'solved') return { kind: 'solver', command: result.commands[0], undo: null };
    // 手戻しの数も、同じ期限で打ち切る（手順の探索で使い切っていたら、少しだけ足す）
    const back = () => undoCountToSolvable(game, { deadline: deadline && Math.max(deadline, Date.now() + UNDO_MIN_MS) });
    if (result.status === 'dead') return { kind: 'dead', command: null, undo: back() };
    const pair = legalPairs(game)[0];
    const lost = result.status === 'unsolvable';
    return { kind: lost ? 'lost' : 'guess', command: { type: 'remove', a: pair.a, b: pair.b }, undo: lost ? back() : null };
}

/**
 * 何手戻せば、並べ替えなしで消し切れる局面に戻るか（記録がなければ、または見つからなければ null）
 * 戻す手の数え方は、画面の「元に戻す」と同じ（並べ替えも1手）
 */
export function undoCountToSolvable(game, { limit = 40, maxNodes = 4000, deadline = Infinity } = {}) {
    const commands = game.commands;
    for (let back = 1; back <= Math.min(limit, commands.length); back++) {
        if (Date.now() >= deadline) return null;
        const before = replay({ seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, commands: commands.slice(0, commands.length - back) });
        if (solve(before, { maxNodes, deadline }).status === 'solved') return back;
    }
    return null;
}

// 1つの操作を説明する文（game はその操作を打つ前の局面）
export function commandText(game, command) {
    if (command.type === 'shuffle') return `牌を並べ替えた（残り${Math.max(0, shufflesLeft(game) - 1)}回）`;
    return `${KIND_NAMES[game.tiles[command.a]]}を消した`;
}
