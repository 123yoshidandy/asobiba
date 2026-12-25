/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(36)（0 空き／1 黒／2 白。マスの番号は rules.js と同じ）。1手は「置く36 × 回す8」の最大288通り
 *
 * 評価：5つ並びの窓（32本）のうち、片方の色だけがある窓を、石の数で点にする（1個 1・2個 8・3個 64・4個 400）。
 *   小盤の真ん中のマスは、回しても動かず、通る線が多いので、少しだけ加点する。
 *   5つ並びができた手は、その色の勝ち（相手だけに5つ並びができる手は負け、両方なら引き分けで 0）
 * 探索：アルファベータ法（ネガマックス）。各段で、全部の手を評価して、高い順に上から数個（breadth）まで読む
 *   読む量は深さと候補の数で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { CELLS, LINES, QUAD_CELLS, SOURCE, XL_CELLS, XL_LINES, XL_QUAD_CELLS, XL_PLAYERS, colorBit, fiveMask } from './rules.js';

export const WIN = 100000;
const WEIGHT = [0, 1, 8, 64, 400];
const CENTERS = [QUAD_CELLS[0][4], QUAD_CELLS[1][4], QUAD_CELLS[2][4], QUAD_CELLS[3][4]];
const CENTER_BONUS = 3;
const LINE_COUNT = LINES.length;
const FLAT = Int8Array.from(LINES.flat());

// 手の符号：sq*8 + quad*2 + (ccw なら 1)
export const encodeMove = (sq, quad, dir) => sq * 8 + quad * 2 + (dir === 'ccw' ? 1 : 0);
export const decodeMove = (code) => ({ sq: code >> 3, quad: (code >> 1) & 3, dir: code & 1 ? 'ccw' : 'cw' });

export const toBoard = (board) => Int8Array.from(board);

const CELLS_OF = QUAD_CELLS.map(list => Int8Array.from(list));
const SRC = { cw: Int8Array.from(SOURCE.cw), ccw: Int8Array.from(SOURCE.ccw) };
const tmp = new Int8Array(9);

// 小盤 quad を、その場で回す
function rotateInPlace(b, quad, ccw) {
    const cells = CELLS_OF[quad];
    const src = ccw ? SRC.ccw : SRC.cw;
    for (let j = 0; j < 9; j++) tmp[j] = b[cells[src[j]]];
    for (let j = 0; j < 9; j++) b[cells[j]] = tmp[j];
}

// dst に src の盤をコピーして、手を打つ
export function applyMove(src, dst, color, code) {
    dst.set(src);
    dst[code >> 3] = color;
    rotateInPlace(dst, (code >> 1) & 3, code & 1);
}

// color から見た評価（color の番とは限らない静的な評価）。5つ並びがあれば勝ち負け（両方なら引き分けの 0）
export function evaluate(b, color) {
    let mine = 0;
    let theirs = 0;
    let fives = 0;
    let score = 0;
    for (let i = 0, k = 0; i < LINE_COUNT; i++, k += 5) {
        let a = 0;
        let c = 0;
        for (let j = 0; j < 5; j++) {
            const v = b[FLAT[k + j]];
            if (v === color) a++;
            else if (v !== 0) c++;
        }
        if (a === 5) mine = 1;
        else if (c === 5) theirs = 1;
        else if (c === 0) score += WEIGHT[a];
        else if (a === 0) score -= WEIGHT[c];
    }
    fives = mine + theirs;
    if (fives === 2) return 0;
    if (mine) return WIN;
    if (theirs) return -WIN;
    for (const sq of CENTERS) {
        if (b[sq] === color) score += CENTER_BONUS;
        else if (b[sq] !== 0) score -= CENTER_BONUS;
    }
    return score;
}

const buffers = Array.from({ length: 8 }, () => ({ child: new Int8Array(CELLS), codes: new Int16Array(288), scores: new Int32Array(288), order: new Int16Array(288) }));

// color の番で、すべての手を評価して、高い順に並べる。返すのは手の数（buffers[ply] の order に、評価の高い順の添字）
function generate(b, color, ply) {
    const buf = buffers[ply];
    let n = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        if (b[sq] !== 0) continue;
        for (let code = sq * 8; code < sq * 8 + 8; code++) {
            applyMove(b, buf.child, color, code);
            buf.codes[n] = code;
            buf.scores[n] = evaluate(buf.child, color);
            n++;
        }
    }
    const idx = Array.from({ length: n }, (_, i) => i);
    // 評価の高い順。同じなら手の符号の小さい順（決まった順になるように）
    idx.sort((x, y) => buf.scores[y] - buf.scores[x] || buf.codes[x] - buf.codes[y]);
    for (let i = 0; i < n; i++) buf.order[i] = idx[i];
    return n;
}

// 深さ depth まで読む（color の番）。breadth[depth] が、その深さで読む手の数
function search(b, color, depth, alpha, beta, breadth, counter, ply) {
    const n = generate(b, color, ply);
    counter.nodes++;
    if (n === 0) return 0;
    const buf = buffers[ply];
    const top = buf.scores[buf.order[0]];
    if (depth === 1 || top >= WIN) return top >= WIN ? WIN + depth : top;
    const limit = Math.min(n, breadth[depth] ?? 6);
    let best = -Infinity;
    const next = new Int8Array(CELLS);
    // 手の数が少ない（盤が埋まっていく）ときは、この段の手を、評価の順のまま先に取り出しておく（下の段が buffers を上書きしないため）
    const picked = new Int16Array(limit);
    for (let i = 0; i < limit; i++) picked[i] = buf.codes[buf.order[i]];
    const pickedScore = new Int32Array(limit);
    for (let i = 0; i < limit; i++) pickedScore[i] = buf.scores[buf.order[i]];
    for (let i = 0; i < limit; i++) {
        let value;
        if (pickedScore[i] <= -WIN || pickedScore[i] === 0 && isFinished(b, color, picked[i], next)) value = pickedScore[i];
        else {
            applyMove(b, next, color, picked[i]);
            if (next.indexOf(0) === -1) value = 0; // 盤が埋まった（誰も並んでいない）
            else value = -search(next, 3 - color, depth - 1, -beta, -alpha, breadth, counter, ply + 1);
        }
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

// 評価が 0 の手が、両方に5つ並びができた引き分けの終局か
function isFinished(b, color, code, scratch) {
    applyMove(b, scratch, color, code);
    let mine = false;
    let theirs = false;
    for (let i = 0, k = 0; i < LINE_COUNT; i++, k += 5) {
        const v = scratch[FLAT[k]];
        if (v === 0) continue;
        let same = true;
        for (let j = 1; j < 5; j++) if (scratch[FLAT[k + j]] !== v) { same = false; break; }
        if (same) {
            if (v === color) mine = true;
            else theirs = true;
        }
    }
    return mine && theirs;
}

// color の番の局面を読んで、候補の手の点を出す。{ scored: [{ code, sq, quad, dir, score }], nodes }
// opt: depth（読む手数）、breadth（深さごとの候補の数。例 { 3: 8, 2: 6 }）、rootLimit（いちばん上の候補の数）
export function analyze(board, color, { depth = 1, breadth = { 3: 8, 2: 6 }, rootLimit = 288 } = {}) {
    const b = Int8Array.from(board);
    const counter = { nodes: 0 };
    const n = generate(b, color, 0);
    const buf = buffers[0];
    const limit = Math.min(n, rootLimit);
    const roots = [];
    for (let i = 0; i < limit; i++) roots.push({ code: buf.codes[buf.order[i]], score: buf.scores[buf.order[i]] });
    const next = new Int8Array(CELLS);
    const scored = roots.map(({ code, score }) => {
        const move = decodeMove(code);
        if (score >= WIN) return { code, ...move, score: WIN + depth };
        if (depth <= 1) return { code, ...move, score };
        applyMove(b, next, color, code);
        if (score === 0 && isFinished(b, color, code, new Int8Array(CELLS))) return { code, ...move, score: 0 };
        if (next.indexOf(0) === -1) return { code, ...move, score: 0 };
        const value = -search(next, 3 - color, depth - 1, -Infinity, Infinity, breadth, counter, 1);
        return { code, ...move, score: value };
    });
    return { scored, nodes: counter.nodes };
}

// ---- 4人の盤（9×9）----
// 手は81マス×回す18通り。相手が3人いて深く読んでも当たらないので、1手読みに、相手の次の一手の勝ちを足して見る
const XL_FLAT = Int8Array.from(XL_LINES.flat());
const XL_CENTERS = XL_QUAD_CELLS.map(list => list[4]);
const XL_ROTATIONS = XL_QUAD_CELLS.flatMap((cells, quad) => ['cw', 'ccw'].map(dir => ({ quad, dir, cells: Int8Array.from(cells), src: SRC[dir] })));

function xlRotate(b, { cells, src }) {
    for (let j = 0; j < 9; j++) tmp[j] = b[cells[src[j]]];
    for (let j = 0; j < 9; j++) b[cells[j]] = tmp[j];
}

// color から見た静的な評価（相手の分は、3人の合計を引く）
function xlEvaluate(b, color) {
    let score = 0;
    for (let k = 0; k < XL_FLAT.length; k += 5) {
        let owner = 0;
        let count = 0;
        for (let j = 0; j < 5; j++) {
            const v = b[XL_FLAT[k + j]];
            if (v === 0) continue;
            if (owner !== 0 && v !== owner) { count = 0; break; }
            owner = v;
            count++;
        }
        if (count === 0 || count > 4) continue;
        score += owner === color ? WEIGHT[count] * 2 : -WEIGHT[count];
    }
    for (const sq of XL_CENTERS) if (b[sq] === color) score += CENTER_BONUS;
    return score;
}

// この盤から1手（置いて回す）で5つ並べられる色の印。回したあとの盤に、4つ以上と空きだけの並びがあればよい
export function xlThreats(b, scratch = new Int8Array(XL_CELLS)) {
    let mask = 0;
    for (const turn of XL_ROTATIONS) {
        scratch.set(b);
        xlRotate(scratch, turn);
        for (let k = 0; k < XL_FLAT.length; k += 5) {
            let owner = 0;
            let count = 0;
            let other = false;
            for (let j = 0; j < 5; j++) {
                const v = scratch[XL_FLAT[k + j]];
                if (v === 0) continue;
                if (owner === 0) owner = v;
                if (v !== owner) { other = true; break; }
                count++;
            }
            if (!other && count >= 4) mask |= colorBit(owner);
        }
    }
    return mask;
}

// color の番の局面を読んで、候補の手の点を出す（analyze と同じ形）。guard は、相手の次の勝ちまで調べる手の数（0 なら調べない）
export function analyzeXl(board, color, { guard = 0 } = {}) {
    const b = Int8Array.from(board);
    const next = new Int8Array(XL_CELLS);
    const scored = [];
    for (let sq = 0; sq < XL_CELLS; sq++) {
        if (b[sq] !== 0) continue;
        XL_ROTATIONS.forEach((turn, i) => {
            next.set(b);
            next[sq] = color;
            xlRotate(next, turn);
            const mask = fiveMask(next);
            let score;
            if (mask & colorBit(color)) score = mask === colorBit(color) ? WIN * 2 : WIN;   // ひとりの勝ちを先に
            else if (mask) score = -WIN;
            else score = xlEvaluate(next, color);
            scored.push({ code: sq * 18 + i, sq, quad: turn.quad, dir: turn.dir, score });
        });
    }
    scored.sort((x, y) => y.score - x.score || x.code - y.code);
    let nodes = scored.length;
    if (!guard || !scored.length || scored[0].score >= WIN) return { scored, nodes };
    const scratch = new Int8Array(XL_CELLS);
    const top = scored.slice(0, guard).filter(m => m.score > -WIN);
    for (const move of top) {
        next.set(b);
        next[move.sq] = color;
        xlRotate(next, XL_ROTATIONS[move.code % 18]);
        const mask = xlThreats(next, scratch);
        nodes++;
        // 次に打つ人ほど重い。自分の次の勝ちの形は、少し足す
        for (let turn = 1; turn < XL_PLAYERS; turn++) {
            const other = (color - 1 + turn) % XL_PLAYERS + 1;
            if (mask & colorBit(other)) move.score -= turn === 1 ? 20000 : 8000;
        }
        if (mask & colorBit(color)) move.score += 600;
    }
    // 調べた手だけを候補にする（調べていない手が、調べて減点された手を追い越さないように）
    return { scored: top.length ? top.sort((x, y) => y.score - x.score || x.code - y.code) : scored.slice(0, 1), nodes };
}
