/**
 * 特別な手（遊び方 special）：始まるときに、1人1枚の札を種から配る（両者に見える）。1局に1度だけ使える。DOM に依存しない
 * - double（二手打ち）：続けて2つ置く
 * - remove（取り除く）：相手の石を1つ取り除いてから、続けて1つ置く（取り除いた点には置けない）
 * - shift（石を動かす）：自分の石を1つ、ほかの空きへ動かしてから、続けて1つ置く（動かした元の点には置けない）
 * - どの札も、使う番に次の勝ちが決まる形を作れない（cardLimit）
 */

import { EMPTY, winningLine } from './rules.js';
import { Position, SHAPE } from './ai.js';
import { createRandom } from './random.js';

export const CARDS = {
    double: { name: '二手打ち', desc: '続けて2つ置く（四は作れない。2つ目は活三も作れない）', steps: ['1つ目を置く点', '2つ目を置く点（四・活三はできない所）'] },
    remove: { name: '取り除く', desc: '相手の石を1つ取り除いてから、1つ置く（四は作れない。活三は1つまで）', steps: ['取り除く相手の石', '続けて置く点（四なし・活三は1つまで）'] },
    shift: { name: '石を動かす', desc: '自分の石を1つ、好きな空きへ動かしてから、1つ置く（四は作れない。活三は1つまで）', steps: ['動かす自分の石', '動かす先の空き', '続けて置く点'] }
};
export const CARD_FROM = 4;      // この手数が終わるまで（両者が2つずつ置くまで）は使えない

// 1人1枚ずつ配る（黒の席を決める乱数とは別の流れ）
export function dealCards(seed, seats = 2) {
    const random = createRandom((seed ^ 0x2c9277b5) >>> 0);
    const ids = Object.keys(CARDS);
    return Array.from({ length: seats }, () => ids[Math.floor(random() * ids.length)]);
}

// 札を使った番に置いた・動かした石（placed）が、条件を満たすか。だめなら理由
// 次の番で勝ちが決まらないように：四（次に五になる形）は作れない。活三（次に活四になる形）は合わせて1つまで
// quiet：活三も作れない石（二手打ちの2つ目）
export function cardLimit(board, size, placed, { wrap = false, quiet = null } = {}) {
    const pos = new Position(board, size, { field: wrap ? 'torus' : 'plain' });
    const threes = new Set();
    for (const sq of placed) {
        const r = Math.floor(sq / size);
        const c = sq % size;
        for (let d = 0; d < 4; d++) {
            const shape = pos.shape(sq, board[sq], d);
            if (shape === SHAPE.FOUR || shape === SHAPE.OPEN4 || shape === SHAPE.FIVE) return '札を使う番は、四や五を作れません';
            // 同じ線の上の2つは、1つと数える
            const line = [r, c, r - c, r + c][d];
            if (shape === SHAPE.OPEN3 && sq === quiet) return '二手打ちの2つ目は、活三を作れません';
            if (shape === SHAPE.OPEN3) threes.add(`${d}:${wrap ? (line + size) % size : line}`);
        }
    }
    return threes.size > 1 ? '札を使う番は、活三を2つ作れません' : null;
}

const isPoint = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < board.length;
const put = (board, sq, color) => {
    const next = [...board];
    next[sq] = color;
    return next;
};

// 札の使い方を確かめて、使ったあとの盤を返す。使えなければ { error }
// 返す：{ board, placed（置いた・動かした先の点。順）, removed（石がなくなった点。なければ null）, command（記録に残す項目） }
export function applyCard(board, size, color, card, command, { wrap = false } = {}) {
    const empty = (b, sq) => isPoint(b, sq) && b[sq] === EMPTY;
    const opponent = 3 - color;
    if (card === 'remove') {
        const { from, sq } = command;
        if (!isPoint(board, from) || board[from] !== opponent) return { error: '取り除けるのは、相手の石です' };
        const cleared = put(board, from, EMPTY);
        if (sq === from || !empty(cleared, sq)) return { error: 'そこには置けません' };
        const after = put(cleared, sq, color);
        const limit = cardLimit(after, size, [sq], { wrap });
        if (limit) return { error: limit };
        return { board: after, placed: [sq], removed: from, command: { from, sq } };
    }
    if (card === 'double') {
        const { sq, sq2 } = command;
        if (!empty(board, sq)) return { error: 'そこには置けません' };
        const first = put(board, sq, color);
        if (winningLine(first, size, sq, { wrap })) return { error: 'そこはふつうに置けば勝ちです' };
        if (!empty(first, sq2)) return { error: '2つ目は、空いている点に置きます' };
        const second = put(first, sq2, color);
        const limit = cardLimit(second, size, [sq, sq2], { wrap, quiet: sq2 });
        if (limit) return { error: limit };
        return { board: second, placed: [sq, sq2], removed: null, command: { sq, sq2 } };
    }
    if (card === 'shift') {
        const { from, to, sq } = command;
        if (!isPoint(board, from) || board[from] !== color) return { error: '動かせるのは、自分の石です' };
        if (!empty(board, to)) return { error: '動かす先は、空いている点です' };
        const moved = put(put(board, from, EMPTY), to, color);
        if (sq === from || !empty(moved, sq)) return { error: 'そこには置けません' };
        const after = put(moved, sq, color);
        const limit = cardLimit(after, size, [to, sq], { wrap });
        if (limit) return { error: limit };
        return { board: after, placed: [to, sq], removed: from, command: { from, to, sq } };
    }
    return { error: '札が正しくありません' };
}

// 選んだ点（picks）を、操作の項目にする
export function cardCommand(card, picks) {
    const keys = card === 'double' ? ['sq', 'sq2'] : card === 'shift' ? ['from', 'to', 'sq'] : ['from', 'sq'];
    return { type: 'card', card, ...Object.fromEntries(keys.map((key, i) => [key, picks[i]])) };
}

// 選んでいる途中の盤（画面の下書き）
export function previewBoard(board, color, card, picks) {
    let next = [...board];
    if (card === 'double' && picks.length >= 1) next = put(next, picks[0], color);
    if (card === 'remove' && picks.length >= 1) next = put(next, picks[0], EMPTY);
    if (card === 'shift' && picks.length >= 2) next = put(put(next, picks[0], EMPTY), picks[1], color);
    return next;
}

// 次に選べる点
export function cardTargets(board, size, color, card, picks, { wrap = false } = {}) {
    const all = board.map((_, sq) => sq);
    const fits = (next, placed, quiet = null) => !cardLimit(next, size, placed, { wrap, quiet });
    if (card === 'remove') {
        if (picks.length === 0) return all.filter(sq => board[sq] === 3 - color);
        const cleared = previewBoard(board, color, card, picks);
        return all.filter(sq => cleared[sq] === EMPTY && sq !== picks[0] && fits(put(cleared, sq, color), [sq]));
    }
    if (card === 'double') {
        if (picks.length === 0) return all.filter(sq => board[sq] === EMPTY && fits(put(board, sq, color), [sq]));
        const first = previewBoard(board, color, card, picks);
        return all.filter(sq => first[sq] === EMPTY && fits(put(first, sq, color), [picks[0], sq], sq));
    }
    const movable = (from) => all.filter(to => board[to] === EMPTY && fits(put(put(board, from, EMPTY), to, color), [to]));
    if (picks.length === 0) return all.filter(sq => board[sq] === color && movable(sq).length);
    if (picks.length === 1) return movable(picks[0]);
    const moved = previewBoard(board, color, card, picks);
    return all.filter(sq => moved[sq] === EMPTY && sq !== picks[0] && fits(put(moved, sq, color), [picks[1], sq]));
}
