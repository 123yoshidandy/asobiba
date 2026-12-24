/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 局面：見返しのビュー（盤・手持ち・手番・段階・手数）。取る駒を選ぶのも1手
 */

import { analyze, decode } from './engine.js';
import { positionOf } from './cpu-player.js';
import { colorOf, ptName } from './rules.js';

export const THRESHOLD = 90;
const OPT = { depth: 3, maxDepth: 6, nodeLimit: 8000 };
const NONE = 24;
const COLOR = { 1: '白', 2: '黒' };

// 指したあとの盤から、指した手を割り出す
function moveBetween(before, after) {
    let from = NONE;
    let to = NONE;
    before.forEach((s, pt) => {
        if (s && !after[pt]) from = pt;
        if (!s && after[pt]) to = pt;
    });
    return { from, to };
}

const toMove = (code, pending) => {
    if (pending) return { from: NONE, to: NONE, rem: code };
    return decode(code);
};

export function judge(position, next) {
    const pending = position.step === 'remove';
    const { scored } = analyze(positionOf(position), OPT);
    if (!scored.length) return null;
    const played = moveBetween(position.board, next.board);
    // ミルを作った手は、そのあとで取る駒を選ぶので、取り方の一番良い点で比べる
    const same = scored.filter(({ code }) => {
        if (pending) return code === played.from;
        const move = decode(code);
        return move.from === played.from && move.to === played.to;
    });
    if (!same.length) return null;
    const max = (list) => list.reduce((a, b) => (b.score > a.score ? b : a));
    const best = max(scored);
    return {
        seat: position.current,
        played: pending ? { from: NONE, to: NONE, rem: played.from } : { ...played, rem: NONE },
        best: toMove(best.code, pending),
        bestScore: best.score,
        score: max(same).score
    };
}

const moveName = ({ from, to, rem }) => {
    const take = rem === NONE ? '' : `${ptName(rem)}を取る`;
    if (to === NONE) return take;
    const main = from === NONE ? `${ptName(to)}に置く手` : `${ptName(from)}→${ptName(to)}`;
    return take ? `${main}（${take}）` : main;
};

export function describe(mark, position) {
    const color = COLOR[colorOf(mark.seat, position.firstSeat ?? 0)];
    const name = position.players[mark.seat]?.name ?? '';
    return { who: !name || name === color ? color : `${color}（${name}）`, played: moveName(mark.played), best: moveName(mark.best) };
}
