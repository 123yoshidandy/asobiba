/**
 * つよい CPU の手の選び方（通常のバックギャモンだけ。DOM に依存しない）
 * - 動かしたあとの局面を、小さいニューラルネット（入力200・隠れ層80・出力3：勝ち・ギャモン勝ち・ギャモン負けの見込み）で評価する
 * - 上位の手は、相手の次の目（21通り）への最善の応手まで読んでから選ぶ
 * 短い対局・ナルディ・プラコト・エイシー・ドゥーシーは対象外（cpu-player.js の手作りの評価を使う）
 */

import { legalPlays, CHECKERS } from './rules.js';
import { HIDDEN, SCALE, WEIGHTS } from './strong-weights.js';

const IN = 200;
const OUT = 3;
const TOP = 5; // 相手の応手まで読む手の数

let net = null;
function load() {
    if (net) return net;
    const bytes = atob(WEIGHTS);
    const all = new Float64Array(bytes.length / 2);
    for (let i = 0; i < all.length; i++) {
        const v = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
        all[i] = (v << 16 >> 16) / SCALE;
    }
    let at = 0;
    const take = n => all.subarray(at, at += n);
    net = { w1: take(IN * HIDDEN), b1: take(HIDDEN), w2: take(HIDDEN * OUT), b2: take(OUT) };
    return net;
}

// この盤に使えるか
export const fitsNet = board => board.length === 2 && board.every(side => side.length === 26 && side.reduce((sum, n) => sum + n, 0) === CHECKERS);

// 入力のうち、0でないもの（番号と値）。me・opp は、それぞれ自分の向きの駒の数（0 はベアオフ、25 はバー）
export function features(me, opp) {
    const list = [];
    const pip = [0, 0];
    const back = [0, 0];
    [me, opp].forEach((side, s) => {
        const base = s * 98;
        for (let i = 1; i <= 24; i++) {
            const n = side[i];
            if (!n) continue;
            const at = base + (i - 1) * 4;
            list.push([at, 1]);
            if (n >= 2) list.push([at + 1, 1]);
            if (n >= 3) list.push([at + 2, 1]);
            if (n > 3) list.push([at + 3, (n - 3) / 2]);
        }
        if (side[25]) list.push([base + 96, side[25] / 2]);
        if (side[0]) list.push([base + 97, side[0] / CHECKERS]);
        for (let i = 1; i <= 25; i++) {
            if (!side[i]) continue;
            pip[s] += i * side[i];
            back[s] = i;
        }
    });
    list.push([196, pip[0] / 100], [197, pip[1] / 100], [198, (pip[1] - pip[0]) / 50], [199, back[0] + back[1] > 25 ? 1 : 0]);
    return list;
}

const squash = x => 1 / (1 + Math.exp(-x));

// 駒を動かし終えた側（me）から見た値打ち。次に振るのは相手。gammon は、ギャモンの点を数えるか（1点勝負では数えない）
export function netValue(me, opp, gammon) {
    if (me[0] === CHECKERS) return opp[0] === 0 && gammon ? 2 : 1;
    const { w1, b1, w2, b2 } = load();
    const hidden = Float64Array.from(b1);
    for (const [i, v] of features(me, opp)) {
        for (let j = 0, base = i * HIDDEN; j < HIDDEN; j++) hidden[j] += w1[base + j] * v;
    }
    for (let j = 0; j < HIDDEN; j++) hidden[j] = squash(hidden[j]);
    const out = [];
    for (let o = 0; o < OUT; o++) {
        let sum = b2[o];
        for (let j = 0; j < HIDDEN; j++) sum += w2[o * HIDDEN + j] * hidden[j];
        out.push(squash(sum));
    }
    return 2 * out[0] - 1 + (gammon ? out[1] - out[2] : 0);
}

// 相手が21通りの目を振り、それぞれ一番よい手を指したあとの、seat の値打ちの平均
function replyValue(board, seat, gammon) {
    const opp = 1 - seat;
    let total = 0;
    for (let a = 1; a <= 6; a++) {
        for (let b = a; b <= 6; b++) {
            const replies = legalPlays(board, opp, [a, b]).plays;
            let best = -Infinity;
            for (const r of replies) best = Math.max(best, netValue(r.board[opp], r.board[seat], gammon));
            if (!replies.length) best = netValue(board[opp], board[seat], gammon);
            total -= (a === b ? 1 : 2) * best;
        }
    }
    return total / 36;
}

// 動かす歩の並びを返す（通る手があるときに呼ぶ）
export function netSteps(board, seat, dice, gammon) {
    const list = legalPlays(board, seat, dice).plays
        .map(play => ({ play, value: netValue(play.board[seat], play.board[1 - seat], gammon) }))
        .sort((a, b) => b.value - a.value);
    if (list.length === 1 || list[0].play.board[seat][0] === CHECKERS) return list[0].play.steps;
    return list.slice(0, TOP)
        .map(({ play }) => ({ play, value: replyValue(play.board, seat, gammon) }))
        .reduce((a, b) => (b.value > a.value ? b : a)).play.steps;
}
