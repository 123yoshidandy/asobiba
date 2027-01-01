/**
 * 五目並べの読み（DOM に依存しない。乱数は使わない）
 *
 * 形の表
 * - 点に石を置いたとして、4つの方向それぞれで、前後4つずつ（9マス）の並びから形を決める
 *   形：五（FIVE）・活四（OPEN4：止められない四）・四（FOUR）・活三（OPEN3：次に活四になる三）・三・活二・二
 * - 9マスのうち真ん中を除く8マス（空き・自分・ふさがり）の組は 3^8＝6561 通りしかないので、最初に表を作る
 *   四は「五になる点の数」、三は「1つ足すと四・活四になるか」、二は「1つ足すと三・活三になるか」で決める（表の中を引き直して作る）
 *
 * 探索
 * - 候補は、石から2マス以内の空き点。攻め（自分の形）と守り（相手がそこに置いたときの形）の値で並べる
 * - 勝ちの手（五）があれば打つ。相手に五の点（四）があれば、そこを止めるしかない（読みの手数を減らさない）
 * - VCF：四を続けて相手に止めさせ、最後に止められない形（五・活四・四四）を作る勝ち筋を探す
 * - αβ探索（ネガマックス）：候補の上位だけを読み、葉では5マスの枠ごとの石の数と、残った脅威（活三・四）で局面を見積もる
 * 5マスの枠の数は、石を置く・外すたびに差分で直すので速い
 *   形を引く8マスの組の番号（点・方向・色ごと）も、同じように差分で直す
 */

import { createNormalizeLevel } from './cpu-levels.js';
import { EMPTY, BLACK, WHITE, HOLE, DIRECTIONS, centerPoint, playableSquares, renjuFoul, caroWins } from './rules.js';
import { createRandom } from './random.js';

// ---- 形 ----

export const SHAPE = { NONE: 0, TWO: 1, OPEN2: 2, THREE: 3, OPEN3: 4, FOUR: 5, OPEN4: 6, FIVE: 7 };
const S = SHAPE;
const R = 4;                      // 真ん中から前後に見るマス
const POW = [1, 3, 9, 27, 81, 243, 729, 2187];

// 8マスの組の番号から、9マスの並び（0 空き・1 自分・2 ふさがり。真ん中は自分）
function decode(index) {
    const cells = new Array(2 * R + 1);
    let k = 0;
    for (let i = 0; i < cells.length; i++) {
        if (i === R) {
            cells[i] = 1;
            continue;
        }
        cells[i] = Math.floor(index / POW[k]) % 3;
        k++;
    }
    return cells;
}

// 真ん中を含む自分の石の続きが、5つ以上か
function fiveThroughCenter(cells) {
    let lo = R;
    let hi = R;
    while (lo > 0 && cells[lo - 1] === 1) lo--;
    while (hi < cells.length - 1 && cells[hi + 1] === 1) hi++;
    return hi - lo + 1 >= 5;
}

const SHAPE_TABLE = new Int8Array(3 ** 8).fill(-1);

function shapeOf(index) {
    if (SHAPE_TABLE[index] >= 0) return SHAPE_TABLE[index];
    const cells = decode(index);
    let result;
    if (fiveThroughCenter(cells)) {
        result = S.FIVE;
    } else {
        // 空きのマスに自分の石を足したときの、組の番号
        const adds = [];
        let k = 0;
        for (let i = 0; i < cells.length; i++) {
            if (i === R) continue;
            if (cells[i] === 0) adds.push({ i, next: index + POW[k] });
            k++;
        }
        const fivePoints = adds.filter(({ i }) => {
            cells[i] = 1;
            const five = fiveThroughCenter(cells);
            cells[i] = 0;
            return five;
        }).length;
        if (fivePoints >= 2) result = S.OPEN4;
        else if (fivePoints === 1) result = S.FOUR;
        else {
            const after = adds.map(({ next }) => shapeOf(next));
            if (after.includes(S.OPEN4)) result = S.OPEN3;
            else if (after.includes(S.FOUR)) result = S.THREE;
            else if (after.includes(S.OPEN3)) result = S.OPEN2;
            else if (after.includes(S.THREE)) result = S.TWO;
            else result = S.NONE;
        }
    }
    SHAPE_TABLE[index] = result;
    return result;
}
for (let i = 0; i < SHAPE_TABLE.length; i++) shapeOf(i);

// 4つの方向の形から、その点の値（攻めの強さ）
export const VALUE = { FIVE: 1e7, WIN: 1e6, FOUR_THREE: 2e5, DOUBLE_THREE: 5e4, FOUR: 1200, OPEN3: 1000 };
function pointValue(counts) {
    if (counts[S.FIVE]) return VALUE.FIVE;
    if (counts[S.OPEN4] || counts[S.FOUR] >= 2) return VALUE.WIN;
    if (counts[S.FOUR] && counts[S.OPEN3]) return VALUE.FOUR_THREE;
    if (counts[S.OPEN3] >= 2) return VALUE.DOUBLE_THREE;
    return counts[S.FOUR] * VALUE.FOUR + counts[S.OPEN3] * VALUE.OPEN3 + counts[S.THREE] * 150 + counts[S.OPEN2] * 120 + counts[S.TWO] * 15 + 1;
}

// 4方向の形の組（3ビットずつ）ごとの、点の値と、黒の禁じ手を確かめる必要があるか（形の表と同じで、対局によらない）
const POINT_TABLE = new Float64Array(8 ** 4);
const FOUL_TABLE = new Uint8Array(8 ** 4);
for (let key = 0; key < POINT_TABLE.length; key++) {
    const counts = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let d = 0; d < 4; d++) counts[(key >> (d * 3)) & 7]++;
    POINT_TABLE[key] = pointValue(counts);
    FOUL_TABLE[key] = counts[S.OPEN3] + counts[S.FOUR] + counts[S.OPEN4] + counts[S.FIVE] >= 2 || counts[S.OPEN4] || counts[S.FIVE] ? 1 : 0;
}

// ---- 盤（探索用） ----

// 盤の大きさごとの下ごしらえ：点ごと・方向ごとの前後8マスの番号（盤の外は -1）、5マスの枠、点が入る枠
const PREP = new Map();
function prepare(size, wrap = false) {
    const key = wrap ? -size : size;
    if (PREP.has(key)) return PREP.get(key);
    // 端がつながる盤では、盤の外は反対の端
    const fix = (v) => (wrap ? (v + size) % size : v);
    const inside = (r, c) => r >= 0 && r < size && c >= 0 && c < size;
    const n = size * size;
    const lines = new Int16Array(n * 4 * 8);
    for (let sq = 0; sq < n; sq++) {
        const r = Math.floor(sq / size);
        const c = sq % size;
        DIRECTIONS.forEach(([dr, dc], d) => {
            let k = 0;
            for (let step = -R; step <= R; step++) {
                if (step === 0) continue;
                const rr = fix(r + dr * step);
                const cc = fix(c + dc * step);
                lines[(sq * 4 + d) * 8 + k] = inside(rr, cc) ? rr * size + cc : -1;
                k++;
            }
        });
    }
    const windows = [];
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            for (const [dr, dc] of DIRECTIONS) {
                const er = r + dr * 4;
                const ec = c + dc * 4;
                if (!wrap && !inside(er, ec)) continue;
                windows.push(Array.from({ length: 5 }, (_, i) => fix(r + dr * i) * size + fix(c + dc * i)));
            }
        }
    }
    const cellWindows = Array.from({ length: n }, () => []);
    windows.forEach((cells, w) => cells.forEach(sq => cellWindows[sq].push(w)));
    // 2マス以内の点
    const near = Array.from({ length: n }, (_, sq) => {
        const list = [];
        const r = Math.floor(sq / size);
        const c = sq % size;
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const rr = fix(r + dr);
                const cc = fix(c + dc);
                if ((!dr && !dc) || !inside(rr, cc)) continue;
                list.push(rr * size + cc);
            }
        }
        return list;
    });
    // 逆引き：石を置いた点が、どの点・方向（slot）の8マスの何番目かと、その桁の重み。盤の外の分は、はじめから「ふさがり」
    const users = Array.from({ length: n }, () => []);
    const outside = new Int16Array(n * 4);
    for (let slot = 0; slot < n * 4; slot++) {
        for (let k = 0; k < 8; k++) {
            const s = lines[slot * 8 + k];
            if (s < 0) outside[slot] += 2 * POW[k];
            else users[s].push(slot, POW[k]);
        }
    }
    const prep = { users: users.map(list => Int16Array.from(list)), outside, windowCount: windows.length, cellWindows: cellWindows.map(list => Int32Array.from(list)), near };
    PREP.set(key, prep);
    return prep;
}

// 5マスの枠の値（同じ色だけが k 個入った枠）
const WINDOW_VALUE = [0, 2, 14, 90, 650, 50000];

export class Position {
    constructor(board, size, { field = 'plain', renju = false, caro = false } = {}) {
        this.caro = caro;         // カロ：両端を止められた五は勝ちにしない（四の形も確かめ直す）
        this.wrap = field === 'torus';
        this.renju = renju;       // 連珠：黒の禁じ手の点は打てず、黒の長連は五にしない
        this.size = size;
        this.gravity = field === 'gravity';
        this.prep = prepare(size, field === 'torus');
        this.board = Int8Array.from(board);
        this.counts = [null, new Int8Array(this.prep.windowCount), new Int8Array(this.prep.windowCount)];
        this.nearCount = new Int16Array(size * size);
        // 色ごとの、点・方向の8マスの組の番号（0 空き・1 自分・2 ふさがり）
        this.codes = [null, Int16Array.from(this.prep.outside), Int16Array.from(this.prep.outside)];
        this.score = 0;           // 黒から見た枠の値の合計
        this.stones = 0;
        const original = this.board;
        this.board = new Int8Array(size * size);
        original.forEach((color, sq) => {
            if (color === HOLE) this.block(sq);
            else if (color) this.place(sq, color);
        });
    }

    windowValue(w) {
        const b = this.counts[BLACK][w];
        const wh = this.counts[WHITE][w];
        if (b && wh) return 0;
        return b ? WINDOW_VALUE[b] : -WINDOW_VALUE[wh];
    }

    // 穴：その点を含む5マスの枠は、どちらの色にも数えない
    block(sq) {
        for (const w of this.prep.cellWindows[sq]) {
            this.score -= this.windowValue(w);
            this.counts[BLACK][w]++;
            this.counts[WHITE][w]++;
        }
        this.mark(sq, 2, 2);
        this.board[sq] = HOLE;
    }

    // sq の中身が変わった分だけ、まわりの組の番号を直す（黒から見た値と、白から見た値の増減）
    mark(sq, black, white) {
        const users = this.prep.users[sq];
        const first = this.codes[BLACK];
        const second = this.codes[WHITE];
        for (let i = 0; i < users.length; i += 2) {
            first[users[i]] += black * users[i + 1];
            second[users[i]] += white * users[i + 1];
        }
    }

    place(sq, color) {
        for (const w of this.prep.cellWindows[sq]) {
            this.score -= this.windowValue(w);
            this.counts[color][w]++;
            this.score += this.windowValue(w);
        }
        for (const s of this.prep.near[sq]) this.nearCount[s]++;
        if (color === BLACK) this.mark(sq, 1, 2);
        else this.mark(sq, 2, 1);
        this.board[sq] = color;
        this.stones++;
    }

    remove(sq) {
        const color = this.board[sq];
        for (const w of this.prep.cellWindows[sq]) {
            this.score -= this.windowValue(w);
            this.counts[color][w]--;
            this.score += this.windowValue(w);
        }
        for (const s of this.prep.near[sq]) this.nearCount[s]--;
        if (color === BLACK) this.mark(sq, -1, -2);
        else this.mark(sq, -2, -1);
        this.board[sq] = EMPTY;
        this.stones--;
    }

    // sq に color を置いたときの、方向 d の形
    shape(sq, color, d) {
        const result = SHAPE_TABLE[this.codes[color][sq * 4 + d]];
        return this.caro && result >= S.FOUR ? this.caroShape(sq, color, d, result) : result;
    }

    // カロ：表の形が四以上のとき、実際に勝ちになる点を数え直す（表の外の石で止まることがある）
    caroShape(sq, color, d, shape) {
        const { board, size, wrap } = this;
        const [dr, dc] = DIRECTIONS[d];
        const wins = (p) => caroWins(board, size, p, dr, dc, color, { wrap });
        const keep = board[sq];
        board[sq] = color;
        let result = S.NONE;
        if (shape === S.FIVE) {
            if (wins(sq)) result = S.FIVE;
        } else {
            const points = [];
            for (let step = -R; step <= R; step++) {
                let r = Math.floor(sq / size) + dr * step;
                let c = (sq % size) + dc * step;
                if (wrap) {
                    r = (r + size) % size;
                    c = (c + size) % size;
                }
                const p = r * size + c;
                if (!step || r < 0 || r >= size || c < 0 || c >= size || board[p] !== EMPTY) continue;
                board[p] = color;
                if (wins(p)) points.push(p);
                board[p] = EMPTY;
            }
            if (points.length) {
                // どこを止められても、ほかで勝てるなら活四
                const open = points.every(p => {
                    board[p] = 3 - color;
                    const left = points.some(q => {
                        if (q === p) return false;
                        board[q] = color;
                        const ok = wins(q);
                        board[q] = EMPTY;
                        return ok;
                    });
                    board[p] = EMPTY;
                    return left;
                });
                result = open ? S.OPEN4 : S.FOUR;
            }
        }
        board[sq] = keep;
        return result;
    }

    // color の勝ちになる点が points のとき、そのすべてを1手で消せる点（相手の石を置く所）。なければ -1
    stopper(points, color) {
        return points.find(t => {
            this.place(t, 3 - color);
            const left = points.some(u => u !== t && this.value(u, color) >= VALUE.FIVE);
            this.remove(t);
            return !left;
        }) ?? -1;
    }

    // sq に color を置いたときの、4方向の形の組
    shapes(sq, color) {
        if (this.caro) return this.shape(sq, color, 0) | (this.shape(sq, color, 1) << 3) | (this.shape(sq, color, 2) << 6) | (this.shape(sq, color, 3) << 9);
        const codes = this.codes[color];
        const s = sq * 4;
        return SHAPE_TABLE[codes[s]] | (SHAPE_TABLE[codes[s + 1]] << 3) | (SHAPE_TABLE[codes[s + 2]] << 6) | (SHAPE_TABLE[codes[s + 3]] << 9);
    }

    // sq に color を置いたときの値（4方向の形をまとめる）
    value(sq, color) {
        const key = this.shapes(sq, color);
        if (this.renju && color === BLACK && FOUL_TABLE[key] && renjuFoul(this.board, this.size, sq) !== null) return 0;
        return POINT_TABLE[key];
    }

    // 黒の禁じ手か
    foulAt(sq) {
        return renjuFoul(this.board, this.size, sq) !== null;
    }

    // 候補の点（石から2マス以内の空き。石がなければ真ん中）
    candidates() {
        const list = [];
        if (this.gravity) {
            const open = playableSquares(this.board, this.size, 'gravity');
            // 最初の一手は、いちばん下の段の真ん中
            return this.stones === 0 ? [open.reduce((best, sq) => (Math.abs((sq % this.size) - (this.size - 1) / 2) < Math.abs((best % this.size) - (this.size - 1) / 2) ? sq : best))] : open;
        }
        if (this.stones === 0) return [centerPoint(this.size)];
        for (let sq = 0; sq < this.board.length; sq++) {
            if (this.board[sq] === EMPTY && this.nearCount[sq] > 0) list.push(sq);
        }
        return list;
    }

    // 候補ごとの攻め（color の値）と守り（相手の値）。五の点と、相手の五の点も集める
    scan(color) {
        const other = 3 - color;
        const moves = [];
        const wins = [];
        const threats = [];       // 相手が置けば五になる点（相手の四）
        let bestAttack = 0;
        let bestDefense = 0;
        for (const sq of this.candidates()) {
            const attack = this.value(sq, color);
            const defense = this.value(sq, other);
            if (this.renju && color === BLACK && attack === 0) {
                // 禁じ手の点は打てない。相手の五の点なら、止められない
                if (defense >= VALUE.FIVE) threats.push(sq);
                continue;
            }
            if (attack >= VALUE.FIVE) wins.push(sq);
            if (defense >= VALUE.FIVE) threats.push(sq);
            if (attack > bestAttack) bestAttack = attack;
            if (defense > bestDefense) bestDefense = defense;
            moves.push({ sq, attack, defense });
        }
        // カロ：止める石で相手の別の五も消えるなら、止める手は1つ
        if (this.caro && threats.length > 1) {
            const stop = this.stopper(threats, other);
            if (stop >= 0) threats.splice(0, threats.length, stop);
        }
        return { moves, wins, threats, bestAttack, bestDefense };
    }

    hash() {
        let h = 2166136261;
        for (let i = 0; i < this.board.length; i++) h = Math.imul(h ^ (this.board[i] + i * 3), 16777619);
        return h >>> 0;
    }
}

// ---- VCF（四の連続で勝つ筋） ----

// 4方向のどれかが四以上（FOUR・OPEN4・FIVE は 5 以上の番号）
const hasFour = (key) => (key & 7) >= S.FOUR || ((key >> 3) & 7) >= S.FOUR || ((key >> 6) & 7) >= S.FOUR || (key >> 9) >= S.FOUR;

// color が四を続けて勝てるなら、その手順（color の手と相手の止めを交互に）を返す。なければ null
// 前提：相手に五の点（四）がない。nodes は読む手の上限（{ left }）
export function findVcf(pos, color, depth, budget = { left: 4000 }) {
    if (depth <= 0 || budget.left <= 0) return null;
    const other = 3 - color;
    const fours = [];
    for (const sq of pos.candidates()) {
        const key = pos.shapes(sq, color);
        if (!hasFour(key)) continue;
        const black = pos.renju && color === BLACK;
        if (black && FOUL_TABLE[key] && pos.foulAt(sq)) continue;
        const value = POINT_TABLE[key];
        // 連珠の黒は、長連になる側の点は五にできないので、活四に見えても止め方を調べる
        if (value >= VALUE.WIN && (!black || value >= VALUE.FIVE)) return [sq];
        fours.push({ sq, value });
    }
    fours.sort((a, b) => b.value - a.value);
    for (const { sq } of fours) {
        if (--budget.left <= 0) return null;
        pos.place(sq, color);
        // 相手が止める点（五の点。四なので1つ）
        let block = -1;
        const points = [];
        for (const s of pos.candidates()) {
            if (pos.value(s, color) >= VALUE.FIVE) points.push(s);
        }
        if (points.length) block = pos.caro && points.length >= 2 ? pos.stopper(points, color) : points[0];
        let line = null;
        if ((pos.renju && color === BLACK && points.length >= 2) || (pos.caro && points.length >= 2 && block < 0)) line = [sq];   // 止めきれない
        else if (pos.renju && color === WHITE && block >= 0 && pos.foulAt(block)) line = [sq];   // 黒は禁じ手で止められない
        else if (block >= 0) {
            pos.place(block, other);
            // 止めた石で相手に四ができたら、この筋はやめる
            let counter = false;
            for (let d = 0; d < 4 && !counter; d++) if (pos.shape(block, other, d) >= S.FOUR) counter = true;
            if (!counter) {
                const rest = findVcf(pos, color, depth - 1, budget);
                if (rest) line = [sq, block, ...rest];
            }
            pos.remove(block);
        }
        pos.remove(sq);
        if (line) return line;
    }
    return null;
}

// ---- αβ探索 ----

const WIN_SCORE = 1e9;
const MAX_PLY = 30;

// 葉の見積もり（手番の color から見た値）
function evaluate(pos, color, info) {
    const base = color === BLACK ? pos.score : -pos.score;
    // 手番の側が止められない形を作れるなら、ほぼ勝ち（重力では、並びを伸ばす点にすぐ置けるとは限らないので、決めつけない）
    if (!pos.gravity && info.bestAttack >= VALUE.WIN && info.threats.length === 0) return WIN_SCORE / 2;
    let value = base;
    // 手番の側の攻めの余地と、相手の脅威（相手の手番なら打てる形）
    value += Math.min(info.bestAttack, VALUE.FOUR_THREE) * 0.2;
    if (info.threats.length === 0) value -= Math.min(info.bestDefense, VALUE.FOUR_THREE) * 0.1;
    return value;
}

function order(info, width, forced) {
    if (forced) return forced;
    const list = info.moves.map(m => ({ sq: m.sq, key: m.attack * 1.1 + m.defense }));
    list.sort((a, b) => b.key - a.key || a.sq - b.sq);
    return list.slice(0, width).map(m => m.sq);
}

// 節で使う、scan の軽い版。候補の一覧は作らず、値のよい順に width 個だけを info.top に残す（width が 0 なら残さない）
// 五の点があれば、そこで打ち切って null。並びは order と同じ（値が同じなら番号の小さい順）
function survey(pos, color, width) {
    if (pos.gravity || pos.stones === 0) {
        const info = pos.scan(color);
        if (info.wins.length) return null;
        info.count = info.moves.length;
        info.top = width ? order(info, width, null) : null;
        return info;
    }
    const other = 3 - color;
    const { board, nearCount } = pos;
    const threats = [];
    const top = [];
    const keys = [];
    let count = 0;
    let bestAttack = 0;
    let bestDefense = 0;
    for (let sq = 0; sq < board.length; sq++) {
        if (board[sq] !== EMPTY || nearCount[sq] <= 0) continue;
        const attack = pos.value(sq, color);
        const defense = pos.value(sq, other);
        if (attack === 0 && pos.renju && color === BLACK) {
            if (defense >= VALUE.FIVE) threats.push(sq);
            continue;
        }
        if (attack >= VALUE.FIVE) return null;
        if (defense >= VALUE.FIVE) threats.push(sq);
        if (attack > bestAttack) bestAttack = attack;
        if (defense > bestDefense) bestDefense = defense;
        count++;
        if (!width) continue;
        const key = attack * 1.1 + defense;
        let i = top.length;
        if (i === width) {
            if (key <= keys[i - 1]) continue;
            i--;
        }
        while (i > 0 && keys[i - 1] < key) {
            keys[i] = keys[i - 1];
            top[i] = top[i - 1];
            i--;
        }
        keys[i] = key;
        top[i] = sq;
    }
    if (pos.caro && threats.length > 1) {
        const stop = pos.stopper(threats, other);
        if (stop >= 0) threats.splice(0, threats.length, stop);
    }
    return { count, top, threats, bestAttack, bestDefense };
}

function negamax(pos, color, depth, alpha, beta, ply, ctx) {
    ctx.nodes++;
    const width = ctx.widths[Math.min(ply, ctx.widths.length - 1)];
    // 読み切る葉では、候補を並べない
    const info = survey(pos, color, depth > 0 && ply < MAX_PLY ? width : 0);
    if (!info) return WIN_SCORE - ply;
    if (info.threats.length >= 2) {
        // 相手の五の点が2つ：止めきれない（同じ点で止まる形もまれにあるが、負けとみる）
        return -(WIN_SCORE - ply - 1);
    }
    if (info.count === 0) return 0;
    // 連珠：黒が止める点が禁じ手なら、止められない
    if (pos.renju && color === BLACK && info.threats.length === 1 && pos.foulAt(info.threats[0])) return -(WIN_SCORE - ply - 1);
    const forced = info.threats.length === 1 ? [info.threats[0]] : null;
    if (!forced && !pos.gravity && info.bestAttack >= VALUE.WIN) return WIN_SCORE - ply - 2;
    if ((depth <= 0 && !forced) || ply >= MAX_PLY || ctx.nodes >= ctx.maxNodes || ctx.timeUp()) return evaluate(pos, color, info);
    let best = -Infinity;
    for (const sq of forced ?? info.top) {
        pos.place(sq, color);
        // 止めるしかない手は、読みの手数に数えない
        const value = -negamax(pos, 3 - color, forced ? depth : depth - 1, -beta, -alpha, ply + 1, ctx);
        pos.remove(sq);
        if (value > best) best = value;
        if (value > alpha) alpha = value;
        if (alpha >= beta) break;
    }
    return best;
}

// 時間の安全弁（数秒）。打ち切りは節の数（maxNodes）で決まり、手元の PC では最長でも 0.3 秒に満たないので、ふつうの端末では先に効かない
// （端末の速さで手が変わらないように）。持ち時間があるときだけ、呼ぶ側が maxMs で短くする
const SAFETY_MS = 5000;

// 強さごとの読み方
export const SEARCH = {
    // sensible：読んで指す割合。残りは、盤の空きから無作為に打つ（五も四も見ない）
    easy: { depth: 0, vcf: 0, widths: [6], maxNodes: 0, noise: 0.4, defense: 0.8, blockRate: 0.85, sensible: 0.025 },
    // slip：読まずに、すぐには負けない点から無作為に打つ割合（CPU の手だけ。ヒントは見落とさない）
    normal: { slip: 0.23, depth: 3, vcf: 6, vcfNodes: 1500, widths: [10, 8, 6], maxNodes: 8000, oppVcf: 0, maxMs: SAFETY_MS },
    strong: { depth: 6, vcf: 16, vcfNodes: 8000, widths: [14, 10, 8, 6, 5, 4], maxNodes: 150000, oppVcf: 10, maxMs: SAFETY_MS }
};

// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
const LEGACY_LEVELS = { expert: 'strong', hard: 'strong', master: 'strong' };
export const normalizeLevel = createNormalizeLevel({ aliases: LEGACY_LEVELS });

// 盤から作るシードの乱数（同じ局面なら同じ値）
export const seeded = (seed) => createRandom(seed);

/**
 * 手を選ぶ。board（0 空き・1 黒・2 白）、color は手番の色
 * options：level（easy・normal・strong）、maxMs（読みを打ち切る時間）、slip（見落としをするか。CPU の手だけ true）
 * 返す：{ sq, reason（'win'・'block'・'vcf'・'search'・'easy'・'random'・'slip'）, line（VCF の手順） }
 */
export function chooseMove(board, size, color, { level = 'normal', maxMs = 3000, now = () => Date.now(), field = 'plain', slip = false, renju = false, caro = false } = {}) {
    level = normalizeLevel(level);
    const conf = SEARCH[level];
    const pos = new Position(board, size, { field, renju, caro });
    const foul = (sq) => renju && color === BLACK && pos.foulAt(sq);
    const random = seeded(pos.hash() ^ (pos.stones * 2654435761));
    const info = pos.scan(color);
    if (info.moves.length === 0) return null;
    if (pos.stones === 0) return { sq: info.moves[0].sq, reason: 'open' };
    if (level === 'easy' && random() >= conf.sensible) {
        // やさしい：ほとんどは読まずに、空いている点から無作為に打つ
        const empties = playableSquares(board, size, field).filter(sq => !foul(sq));
        return { sq: empties[Math.floor(random() * empties.length)], reason: 'random' };
    }
    if (info.wins.length) return { sq: info.wins[0], reason: 'win' };

    // 連珠の黒は、禁じ手の点では止められない
    const threats = info.threats.filter(sq => !foul(sq));
    if (level === 'easy') return chooseEasy({ ...info, threats }, conf, random);

    if (threats.length) info.threats = threats;
    if (threats.length) return { sq: info.threats[0], reason: 'block' };
    if (slip && conf.slip && random() < conf.slip) {
        const sq = slipPoint(pos, info, color, random);
        if (sq !== null) return { sq, reason: 'slip' };
    }
    // 重力では、四の次の点にすぐ置けるとは限らないので、VCF は読まない
    if (conf.vcf && !pos.gravity) {
        const line = findVcf(pos, color, conf.vcf, { left: conf.vcfNodes });
        if (line) return { sq: line[0], reason: 'vcf', line };
    }

    const started = now();
    const ctx = {
        nodes: 0,
        maxNodes: conf.maxNodes,
        widths: conf.widths,
        timeUp: () => now() - started > Math.min(maxMs, conf.maxMs ?? maxMs)
    };
    const roots = order(info, conf.widths[0] + 2, null);
    // 相手が四を続けて勝てる筋が残る手は避ける（つよいだけ）
    const opponentVcf = (sq) => {
        if (!conf.oppVcf || pos.gravity) return false;
        pos.place(sq, color);
        const after = pos.scan(3 - color);
        // こちらに四があれば、相手はまず止めるので、相手の VCF は始まらない
        const result = after.threats.length === 0 && Boolean(findVcf(pos, 3 - color, conf.oppVcf, { left: 1500 }));
        pos.remove(sq);
        return result;
    };
    const scored = [];
    let alpha = -Infinity;
    for (const sq of roots) {
        pos.place(sq, color);
        const value = -negamax(pos, 3 - color, conf.depth - 1, -Infinity, -alpha + 1, 1, ctx);
        pos.remove(sq);
        scored.push({ sq, value, tie: random() });
        if (value > alpha) alpha = value;
    }
    scored.sort((a, b) => b.value - a.value || b.tie - a.tie);
    for (const entry of scored.slice(0, 5)) {
        if (entry.value <= -WIN_SCORE / 2) break;
        if (!opponentVcf(entry.sq)) return { sq: entry.sq, reason: 'search', value: entry.value };
    }
    return { sq: scored[0].sq, reason: 'search', value: scored[0].value };
}

// 見落とし：読まずに、石の近くの点から無作為に選ぶ。打った直後に相手が五を作れる点は選ばない（なければ null）
function slipPoint(pos, info, color, random) {
    const pool = info.moves.map(m => m.sq);
    while (pool.length) {
        const [sq] = pool.splice(Math.floor(random() * pool.length), 1);
        pos.place(sq, color);
        const loses = pos.scan(3 - color).wins.length > 0;
        pos.remove(sq);
        if (!loses) return sq;
    }
    return null;
}

// やさしい：五は逃さないが、相手の四を見落とすことがあり、上位の手から乱数で選ぶ。守りを軽く見る
function chooseEasy(info, conf, random) {
    if (info.threats.length && random() < conf.blockRate) return { sq: info.threats[0], reason: 'block' };
    const list = info.moves.map(m => ({ sq: m.sq, key: (m.attack + m.defense * conf.defense) * (1 + (random() - 0.5) * 2 * conf.noise) }));
    list.sort((a, b) => b.key - a.key || a.sq - b.sq);
    const top = list.slice(0, conf.widths[0]);
    // 上ほど選ばれやすい
    const pick = Math.floor(random() ** 2.2 * top.length);
    return { sq: top[pick].sq, reason: 'easy' };
}
