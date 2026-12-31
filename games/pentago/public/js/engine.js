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

// ---- 全部の手の評価（速くするための表） ----
// 盤は、小盤ごと・色ごとの9ビットで持つ。小盤とビットの並びごとに、32本の並びそれぞれの石の数を、1本1バイト（4本で1語・8語）にしておく
// 自分の数を下の4ビット、相手の数を上の4ビットに入れて足し合わせると、8語を2本ずつ表で引くだけで点になる
const WORDS = 8;
const COUNTS = new Int32Array(4 * 512 * WORDS);
for (let quad = 0; quad < 4; quad++) {
    for (let mask = 0; mask < 512; mask++) {
        LINES.forEach((line, i) => {
            let n = 0;
            for (let j = 0; j < 9; j++) if ((mask >> j) & 1 && line.includes(QUAD_CELLS[quad][j])) n++;
            COUNTS[(quad * 512 + mask) * WORDS + (i >> 2)] |= n << ((i & 3) * 8);
        });
    }
}
// 回したあとの小盤のビットの並び（ROTATED[dir][mask]。dir は 0 時計回り・1 反時計回り）
const ROTATED = [SRC.cw, SRC.ccw].map(src => Int16Array.from({ length: 512 }, (_, mask) => src.reduce((out, from, j) => out | (((mask >> from) & 1) << j), 0)));
// 2本分のバイトの点
const PAIR = new Int16Array(65536);
const lineScore = (byte) => {
    const a = byte & 15;
    const c = byte >> 4;
    if (a > 4 || c > 4) return 0;
    return c === 0 ? WEIGHT[a] : a === 0 ? -WEIGHT[c] : 0;
};
for (let i = 0; i < 65536; i++) PAIR[i] = lineScore(i & 255) + lineScore(i >>> 8);
// マスの、小盤の番号と小盤の中の位置
const QUAD_OF = new Int8Array(CELLS);
const AT = new Int8Array(CELLS);
QUAD_CELLS.forEach((cells, quad) => cells.forEach((sq, j) => { QUAD_OF[sq] = quad; AT[sq] = j; }));

const mine = new Int16Array(4);
const theirs = new Int16Array(4);
const total = new Int32Array(WORDS);
const deltas = new Int32Array(8 * WORDS);   // 石を置かない小盤を回したときの、語の増減（小盤 × 向き）
const word = new Int32Array(WORDS);
const moveCodes = new Int16Array(288);
const moveScores = new Int32Array(288);

// color の番で、すべての手を評価して moveCodes・moveScores に符号の小さい順に書き、手の数を返す
// beta 以上の手が出たら打ち切る（読みの末端で、いちばん高い点だけが要るとき）
function scoreMoves(b, color, beta = Infinity) {
    mine.fill(0);
    theirs.fill(0);
    let centers = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        const v = b[sq];
        if (v === 0) continue;
        (v === color ? mine : theirs)[QUAD_OF[sq]] |= 1 << AT[sq];
        if (AT[sq] === 4) centers += v === color ? CENTER_BONUS : -CENTER_BONUS;
    }
    for (let w = 0; w < WORDS; w++) {
        let sum = 0;
        for (let quad = 0; quad < 4; quad++) sum += COUNTS[(quad * 512 + mine[quad]) * WORDS + w] + (COUNTS[(quad * 512 + theirs[quad]) * WORDS + w] << 4);
        total[w] = sum;
    }
    for (let turn = 0; turn < 8; turn++) {
        const quad = turn >> 1;
        const rotate = ROTATED[turn & 1];
        const a = (quad * 512 + mine[quad]) * WORDS;
        const c = (quad * 512 + theirs[quad]) * WORDS;
        const ra = (quad * 512 + rotate[mine[quad]]) * WORDS;
        const rc = (quad * 512 + rotate[theirs[quad]]) * WORDS;
        for (let w = 0; w < WORDS; w++) deltas[turn * WORDS + w] = COUNTS[ra + w] - COUNTS[a + w] + ((COUNTS[rc + w] - COUNTS[c + w]) << 4);
    }
    let n = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        if (b[sq] !== 0) continue;
        const home = QUAD_OF[sq];
        const bit = 1 << AT[sq];
        const placed = (home * 512 + bit) * WORDS;
        const center = centers + (AT[sq] === 4 ? CENTER_BONUS : 0);
        for (let turn = 0; turn < 8; turn++) {
            if ((turn >> 1) === home) {
                const rotate = ROTATED[turn & 1];
                const a = (home * 512 + mine[home]) * WORDS;
                const c = (home * 512 + theirs[home]) * WORDS;
                const ra = (home * 512 + rotate[mine[home] | bit]) * WORDS;
                const rc = (home * 512 + rotate[theirs[home]]) * WORDS;
                for (let w = 0; w < WORDS; w++) word[w] = total[w] + COUNTS[ra + w] - COUNTS[a + w] + ((COUNTS[rc + w] - COUNTS[c + w]) << 4);
            } else {
                for (let w = 0; w < WORDS; w++) word[w] = total[w] + deltas[turn * WORDS + w] + COUNTS[placed + w];
            }
            let score = center;
            let fives = 0;
            for (let w = 0; w < WORDS; w++) {
                const v = word[w];
                fives |= (v + 0x33333333) & 0x88888888;   // どれかの4ビットが5なら、その一番上の位が立つ
                score += PAIR[v & 0xffff] + PAIR[v >>> 16];
            }
            if (fives !== 0) {
                const win = (fives & 0x08080808) !== 0;
                const lose = (fives & 0x80808080) !== 0;
                score = win && lose ? 0 : win ? WIN : -WIN;
            }
            moveCodes[n] = sq * 8 + turn;
            moveScores[n] = score;
            n++;
            if (score >= beta) return n;
        }
    }
    return n;
}

const buffers = Array.from({ length: 8 }, () => ({ codes: new Int16Array(288), scores: new Int32Array(288) }));

// 全部の手から、評価の高い順（同じなら手の符号の小さい順）に limit 個を buffers[ply] に入れる。返すのは手の数の全体
function generate(b, color, ply, limit) {
    const { codes, scores } = buffers[ply];
    const n = scoreMoves(b, color);
    let size = 0;
    for (let i = 0; i < n; i++) {
        const score = moveScores[i];
        if (size === limit && score <= scores[size - 1]) continue;
        let j = size === limit ? size - 1 : size++;
        while (j > 0 && scores[j - 1] < score) {
            scores[j] = scores[j - 1];
            codes[j] = codes[j - 1];
            j--;
        }
        scores[j] = score;
        codes[j] = moveCodes[i];
    }
    return n;
}

// 読みの末端：いちばん高い手の点。beta 以上が出れば、それより上は読みの結果に関わらないので打ち切る
function leaf(b, color, depth, beta, counter) {
    const n = scoreMoves(b, color, beta);
    counter.nodes++;
    if (n === 0) return 0;
    let top = moveScores[0];
    for (let i = 1; i < n; i++) if (moveScores[i] > top) top = moveScores[i];
    return top >= WIN ? WIN + depth : top;
}

// 深さ depth まで読む（color の番）。breadth[depth] が、その深さで読む手の数
function search(b, color, depth, alpha, beta, breadth, counter, ply) {
    if (depth === 1) return leaf(b, color, depth, beta, counter);
    const width = breadth[depth] ?? 6;
    const n = generate(b, color, ply, width);
    counter.nodes++;
    if (n === 0) return 0;
    const { codes: picked, scores: pickedScore } = buffers[ply];
    if (pickedScore[0] >= WIN) return WIN + depth;
    const limit = Math.min(n, width);
    let best = -Infinity;
    const next = new Int8Array(CELLS);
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
    const n = generate(b, color, 0, Math.min(Math.max(rootLimit, 1), 288));
    const buf = buffers[0];
    const limit = Math.min(n, rootLimit);
    const roots = [];
    for (let i = 0; i < limit; i++) roots.push({ code: buf.codes[i], score: buf.scores[i] });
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

// 並びごと・マスごとの表
const XL_LINE_COUNT = XL_LINES.length;
const XL_THROUGH = Array.from({ length: XL_CELLS }, (_, sq) => Int16Array.from(XL_LINES.flatMap((line, i) => (line.includes(sq) ? [i] : []))));

// 並び1本の、color から見た点と、5つ並んでいる色の印
function xlLine(b, i, color, out) {
    let owner = 0;
    let count = 0;
    let mixed = false;
    for (let j = i * 5, end = j + 5; j < end; j++) {
        const v = b[XL_FLAT[j]];
        if (v === 0) continue;
        if (owner !== 0 && v !== owner) { mixed = true; break; }
        owner = v;
        count++;
    }
    out.score = 0;
    out.five = 0;
    if (mixed || count === 0) return out;
    if (count > 4) out.five = colorBit(owner);
    else out.score = owner === color ? WEIGHT[count] * 2 : -WEIGHT[count];
    return out;
}

// 置いて回したあとの盤を全部、点にする（[{ code, sq, quad, dir, score }]）
function xlScoreMoves(b, color) {
    const line = { score: 0, five: 0 };
    const rotatedBoard = new Int8Array(XL_CELLS);
    const boards = XL_ROTATIONS.map((turn) => {
        rotatedBoard.set(b);
        xlRotate(rotatedBoard, turn);
        const board = Int8Array.from(rotatedBoard);
        let sum = 0;
        let five = 0;
        const value = new Int32Array(XL_LINE_COUNT);
        for (let i = 0; i < XL_LINE_COUNT; i++) {
            xlLine(board, i, color, line);
            value[i] = line.score;
            sum += line.score;
            five |= line.five;
        }
        for (const sq of XL_CENTERS) if (board[sq] === color) sum += CENTER_BONUS;
        // moved[sq]：回す前に sq に置いた石が、回したあとに来るマス
        const moved = Int16Array.from({ length: XL_CELLS }, (_, sq) => sq);
        turn.src.forEach((from, j) => { moved[turn.cells[from]] = turn.cells[j]; });
        return { board, value, sum, five, moved };
    });
    const centers = new Uint8Array(XL_CELLS);
    for (const sq of XL_CENTERS) centers[sq] = 1;
    const scored = [];
    for (let sq = 0; sq < XL_CELLS; sq++) {
        if (b[sq] !== 0) continue;
        for (let i = 0; i < XL_ROTATIONS.length; i++) {
            const { board, value, sum, five, moved } = boards[i];
            const at = moved[sq];
            board[at] = color;
            let score = sum + (centers[at] ? CENTER_BONUS : 0);
            let mask = five;
            const through = XL_THROUGH[at];
            for (let k = 0; k < through.length; k++) {
                xlLine(board, through[k], color, line);
                score += line.score - value[through[k]];
                mask |= line.five;
            }
            board[at] = 0;
            if (mask & colorBit(color)) score = mask === colorBit(color) ? WIN * 2 : WIN;   // ひとりの勝ちを先に
            else if (mask) score = -WIN;
            const turn = XL_ROTATIONS[i];
            scored.push({ code: sq * 18 + i, sq, quad: turn.quad, dir: turn.dir, score });
        }
    }
    return scored;
}

// color の番の局面を読んで、候補の手の点を出す（analyze と同じ形）。guard は、相手の次の勝ちまで調べる手の数（0 なら調べない）
export function analyzeXl(board, color, { guard = 0 } = {}) {
    const b = Int8Array.from(board);
    const next = new Int8Array(XL_CELLS);
    const scored = xlScoreMoves(b, color);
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
