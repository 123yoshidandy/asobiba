/**
 * 番号の石（DOM に依存しない）：番号の並びと、この遊び方の CPU
 * 置く石の番号は、色ごとに何個目に置くかで決まる。並びは対局のシードから作り、黒と白で同じ（1〜5 が5個ずつのまとまり）
 * 最初の4つの石の番号は 1。石を返すと、その番号が返した側の点になる
 */

import { createRandom } from './random.js';
import { toBoard, geoOf, canMove, doMove } from './engine.js';
import { colorOf, sizeOf, HOLE } from './rules.js';

export const START_NUMBER = 1;
export const SHOWN_AHEAD = 8;       // ビューに入れる、この先の番号の数

export function numberSequence(seed, length) {
    const random = createRandom(((seed ?? 0) ^ 0x5bd1e995) >>> 0);
    const out = [];
    while (out.length < length) {
        const bag = [1, 2, 3, 4, 5];
        for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        out.push(...bag);
    }
    return out.slice(0, length);
}

// ---- CPU ----

const OPTIONS = {
    easy: { depth: 1, exact: 0, random: 0.85 },
    normal: { depth: 2, exact: 6, random: 0.2 },
    strong: { depth: 3, maxDepth: 8, nodeLimit: 60000, exact: 10, exactLimit: 300000 }
};
const WIN = 1000000;
const ABORT = Symbol('abort');

function search(view, color, depth, limit) {
    const geo = geoOf(sizeOf(view.board));
    const b = toBoard(view.board, geo.n);
    const nums = new Int8Array(b.length);
    view.nums.forEach((v, sq) => { nums[geo.toIdx(sq)] = v; });
    const side = view.current;
    const queue = { [color]: view.upcoming[side], [3 - color]: view.upcoming[1 - side] };
    const used = [0, 0, 0];
    const stack = new Int16Array(geo.cells * geo.cells);
    let nodes = 0;

    const mobility = (me, opp) => {
        let n = 0;
        for (const idx of geo.order) if (canMove(b, idx, me, opp, geo.dirs)) n++;
        return n;
    };
    const evaluate = (me, opp, diff) => {
        let weight = 0;
        for (const idx of geo.order) {
            if (b[idx] === me) weight += geo.weight[idx];
            else if (b[idx] === opp) weight -= geo.weight[idx];
        }
        return diff * 12 + weight * 0.6 + 5 * (mobility(me, opp) - mobility(opp, me));
    };
    // 1手置いて続きを読み、戻す。置けなければ null
    const tryMove = (idx, me, opp, diff, d, alpha, beta, top) => {
        const n = doMove(b, idx, me, opp, stack, top, geo.dirs);
        if (!n) return null;
        let gain = 0;
        for (let k = 0; k < n; k++) gain += nums[stack[top + k]];
        nums[idx] = queue[me][used[me]] ?? 3;
        used[me]++;
        const v = -walk(opp, me, -(diff + gain), d - 1, -beta, -alpha, false, top + n);
        used[me]--;
        nums[idx] = 0;
        b[idx] = 0;
        for (let k = 0; k < n; k++) b[stack[top + k]] = opp;
        return v;
    };
    const walk = (me, opp, diff, d, alpha, beta, passed, top) => {
        if (++nodes > limit) throw ABORT;
        if (d <= 0) return evaluate(me, opp, diff);
        let best = -Infinity;
        for (const idx of geo.order) {
            if (b[idx] !== 0) continue;
            const v = tryMove(idx, me, opp, diff, d, alpha, beta, top);
            if (v === null) continue;
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        if (best !== -Infinity) return best;
        if (passed) return diff > 0 ? WIN + diff : diff < 0 ? -WIN + diff : 0;
        return -walk(opp, me, -diff, d, -beta, -alpha, true, top);
    };

    const diff = view.scores[side] - view.scores[1 - side];
    const scored = [];
    for (const sq of view.moves) {
        const v = tryMove(geo.toIdx(sq), color, 3 - color, diff, depth, -Infinity, Infinity, 0);
        if (v !== null) scored.push({ sq, score: v });
    }
    return { scored, nodes };
}

// 打つマス（手がなければ null）
export function chooseNumbers(view, level, random) {
    const opt = OPTIONS[level] ?? OPTIONS.normal;
    const moves = view.moves ?? [];
    if (!moves.length) return null;
    if (opt.random && random() < opt.random) return moves[Math.floor(random() * moves.length)];
    const color = colorOf(view.current, view.blackSeat ?? 0);
    const empties = view.board.filter(v => v !== HOLE && !v).length;
    const attempt = (depth, limit) => {
        try {
            return search(view, color, depth, limit);
        } catch (error) {
            if (error !== ABORT) throw error;
            return null;
        }
    };
    let result = empties <= opt.exact ? attempt(empties + 1, opt.exactLimit ?? Infinity) : null;
    if (!result) {
        result = attempt(opt.depth, Infinity);
        let spent = result.nodes;
        for (let d = opt.depth + 1; d <= (opt.maxDepth ?? opt.depth) && spent < opt.nodeLimit; d++) {
            const next = attempt(d, opt.nodeLimit - spent);
            if (!next) break;
            spent += next.nodes;
            result = next;
        }
    }
    let best = null;
    let bestScore = -Infinity;
    for (const { sq, score } of result.scored) {
        const value = score + random() * 0.5;
        if (value > bestScore) { bestScore = value; best = sq; }
    }
    return best;
}
