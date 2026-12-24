/**
 * 1回分の進め方（DOM に依存しない。ゲームの進行と CPU の読みで共通）
 * round = { hands, table, owner, passes（続けて取った人数）, turn, captured, chips, used（取ってすぐ出すを使ったか）, must, moves, over }
 */

import { showsOf, turned } from './cards.js';

export const MAX_MOVES = 200;   // 出すと取るが続いて終わらないときの打ち切り

export function createRound(hands, starter) {
    return {
        hands, table: [], owner: null, passes: 0, turn: starter,
        captured: hands.map(() => 0), chips: hands.map(() => 0), used: hands.map(() => false),
        must: false, moves: 0, over: null
    };
}

export const cloneRound = (r) => ({
    ...r, hands: r.hands.map(h => h.slice()), table: r.table.slice(), captured: r.captured.slice(), chips: r.chips.slice(), used: r.used.slice()
});

// 取った札を入れたあとの手札
export function inserted(hand, card, at) {
    const next = hand.slice();
    next.splice(at, 0, card);
    return next;
}

export const takenCard = (table, end, flip) => {
    const card = end === 'left' ? table[0] : table[table.length - 1];
    return flip ? turned(card) : card;
};
export const tableAfter = (table, end) => (end === 'left' ? table.slice(1) : table.slice(0, -1));

// 「取ってすぐ出す」ができる取り方か
export function canTakeAndShow(r, seat, { end, at, flip }) {
    if (r.used[seat] || !r.table.length) return false;
    return showsOf(inserted(r.hands[seat], takenCard(r.table, end, flip), at), tableAfter(r.table, end)).length > 0;
}

// 打てる手でなければ理由を返す
export function moveError(r, seat, move) {
    if (r.over || r.turn !== seat) return 'あなたの番ではありません';
    if (move.type === 'show') {
        const ok = showsOf(r.hands[seat], r.table).some(s => s.start === move.start && s.count === move.count);
        return ok ? null : '続いて並んだ札で、場より強い組を出してください';
    }
    if (move.type !== 'scout') return '今はその操作はできません';
    if (r.must) return '取ったので、続けて出してください';
    if (!r.table.length) return '場に札がないので、出してください';
    if (move.end !== 'left' && move.end !== 'right') return '場の端の札を選んでください';
    if (typeof move.flip !== 'boolean' || typeof move.both !== 'boolean') return '操作が正しくありません';
    if (!Number.isInteger(move.at) || move.at < 0 || move.at > r.hands[seat].length) return '入れる場所が正しくありません';
    if (move.both && r.used[seat]) return '「取ってすぐ出す」は、この回はもう使いました';
    if (move.both && !canTakeAndShow(r, seat, move)) return 'その取り方では、続けて出せる組がありません';
    return null;
}

// 打てる手を進める（r を書き換える）。moveError が null の手だけを渡す
export function applyMove(r, move) {
    const seat = r.turn;
    const count = r.hands.length;
    r.moves++;
    if (move.type === 'show') {
        const shown = r.hands[seat].splice(move.start, move.count);
        r.captured[seat] += r.table.length;
        r.table = shown;
        r.owner = seat;
        r.passes = 0;
        r.must = false;
        if (!r.hands[seat].length) r.over = { reason: 'empty', seat };
        else r.turn = (seat + 1) % count;
    } else {
        const card = takenCard(r.table, move.end, move.flip);
        r.table = tableAfter(r.table, move.end);
        r.hands[seat] = inserted(r.hands[seat], card, move.at);
        r.chips[r.owner]++;
        if (move.both) {
            r.used[seat] = true;
            r.must = true;
        } else {
            r.passes++;
            if (r.passes >= count - 1) r.over = { reason: 'held', seat: r.owner };
            else r.turn = (seat + 1) % count;
        }
    }
    if (!r.over && !r.must && r.moves >= MAX_MOVES) r.over = { reason: 'long', seat: null };
    return r;
}

// 回の点：取った札＋印−残った手札。全員が取って終わったときの場の持ち主は、手札を引かない
export function scoresOfRound(r) {
    return r.hands.map((hand, seat) => {
        const left = r.over?.reason === 'held' && r.over.seat === seat ? 0 : hand.length;
        return { captured: r.captured[seat], chips: r.chips[seat], left, score: r.captured[seat] + r.chips[seat] - left };
    });
}
