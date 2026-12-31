/**
 * CPU の読み（DOM に依存しない）
 *
 * - ネガマックスのアルファベータ法（PVS）を、1手ずつ深くしながら繰り返す（反復深化）
 * - 末端は、駒を取る手だけを読み進めてから評価する（静止探索）。取り合いの途中で評価して、駒をただで渡す手を選ばないように
 * - 手の順番：前の読みの最善手 → 取る手（価値の高い駒を、価値の低い駒で取る順）→ キラー → よく効いた手（ヒストリー）
 * - 置換表・ヌルムーブ・後ろの手を浅く読む（LMR）・チェックの延長で、同じ局面の数で深く読む
 * - 同じ局面の繰り返しと 50手は、読みの中でも引き分け（0点）として扱う
 * - 読む量は局面の数（nodeLimit）で打ち切る。時間は使わない（端末の速さで手が変わらないように。テストで再現できるように）
 *   打ち切った深さの読みは捨て、前の深さの答えを使う。時間（maxMs）は、思わぬ重さで止まらないための安全弁だけ
 * - 置換表などは、読むたびに空にする（前に読んだ局面で答えが変わらないように）
 */

import {
    Position, WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING,
    moveTo, moveFrom, movePromo, moveFlag, FLAG_EP, findMove, encodeMove, isDrop, dropType, pieceOf, DROP_TYPES
} from './rules.js';

export const MATE = 30000;
const INF = 32000;
const MAX_PLY = 64;

// ---- 評価 ----

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const VALUE_EG = [0, 120, 300, 320, 520, 940, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];

// 駒の位置の点（白から見た表。1行目が8段目）
const PST_MG = [
    null,
    [ // ポーン
        0, 0, 0, 0, 0, 0, 0, 0,
        50, 50, 50, 50, 50, 50, 50, 50,
        10, 10, 20, 30, 30, 20, 10, 10,
        5, 5, 10, 25, 25, 10, 5, 5,
        0, 0, 5, 20, 20, 0, 0, 0,
        5, -5, -10, 0, 0, -10, -5, 5,
        5, 10, 10, -20, -20, 10, 10, 5,
        0, 0, 0, 0, 0, 0, 0, 0],
    [ // ナイト
        -50, -40, -30, -30, -30, -30, -40, -50,
        -40, -20, 0, 0, 0, 0, -20, -40,
        -30, 0, 10, 15, 15, 10, 0, -30,
        -30, 5, 15, 20, 20, 15, 5, -30,
        -30, 0, 15, 20, 20, 15, 0, -30,
        -30, 5, 10, 15, 15, 10, 5, -30,
        -40, -20, 0, 5, 5, 0, -20, -40,
        -50, -40, -30, -30, -30, -30, -40, -50],
    [ // ビショップ
        -20, -10, -10, -10, -10, -10, -10, -20,
        -10, 0, 0, 0, 0, 0, 0, -10,
        -10, 0, 5, 10, 10, 5, 0, -10,
        -10, 5, 5, 10, 10, 5, 5, -10,
        -10, 0, 10, 10, 10, 10, 0, -10,
        -10, 10, 10, 10, 10, 10, 10, -10,
        -10, 5, 0, 0, 0, 0, 5, -10,
        -20, -10, -10, -10, -10, -10, -10, -20],
    [ // ルーク
        0, 0, 0, 0, 0, 0, 0, 0,
        5, 10, 10, 10, 10, 10, 10, 5,
        -5, 0, 0, 0, 0, 0, 0, -5,
        -5, 0, 0, 0, 0, 0, 0, -5,
        -5, 0, 0, 0, 0, 0, 0, -5,
        -5, 0, 0, 0, 0, 0, 0, -5,
        -5, 0, 0, 0, 0, 0, 0, -5,
        0, 0, 0, 5, 5, 0, 0, 0],
    [ // クイーン
        -20, -10, -10, -5, -5, -10, -10, -20,
        -10, 0, 0, 0, 0, 0, 0, -10,
        -10, 0, 5, 5, 5, 5, 0, -10,
        -5, 0, 5, 5, 5, 5, 0, -5,
        0, 0, 5, 5, 5, 5, 0, -5,
        -10, 5, 5, 5, 5, 5, 0, -10,
        -10, 0, 5, 0, 0, 0, 0, -10,
        -20, -10, -10, -5, -5, -10, -10, -20],
    [ // キング（序盤・中盤は隅に囲う）
        -30, -40, -40, -50, -50, -40, -40, -30,
        -30, -40, -40, -50, -50, -40, -40, -30,
        -30, -40, -40, -50, -50, -40, -40, -30,
        -30, -40, -40, -50, -50, -40, -40, -30,
        -20, -30, -30, -40, -40, -30, -30, -20,
        -10, -20, -20, -20, -20, -20, -20, -10,
        20, 20, 0, 0, 0, 0, 20, 20,
        20, 30, 10, 0, 0, 10, 30, 20]
];
const PST_EG = [
    null,
    [ // ポーン（終盤は進むほど良い）
        0, 0, 0, 0, 0, 0, 0, 0,
        80, 80, 80, 80, 80, 80, 80, 80,
        50, 50, 50, 50, 50, 50, 50, 50,
        30, 30, 30, 30, 30, 30, 30, 30,
        15, 15, 15, 15, 15, 15, 15, 15,
        5, 5, 5, 5, 5, 5, 5, 5,
        0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0],
    PST_MG[2],
    PST_MG[3],
    PST_MG[4],
    PST_MG[5],
    [ // キング（終盤は真ん中へ）
        -50, -40, -30, -20, -20, -30, -40, -50,
        -30, -20, -10, 0, 0, -10, -20, -30,
        -30, -10, 20, 30, 30, 20, -10, -30,
        -30, -10, 30, 40, 40, 30, -10, -30,
        -30, -10, 30, 40, 40, 30, -10, -30,
        -30, -10, 20, 30, 30, 20, -10, -30,
        -30, -30, 0, 0, 0, 0, -30, -30,
        -50, -30, -30, -30, -30, -30, -30, -50]
];
const PASSED = [0, 10, 15, 25, 45, 75, 110, 0]; // 自分から見た段ごとの、通ったポーンの点（終盤）

const pawnMax = new Int8Array(8);  // 黒のポーンの、列ごとの一番上の段（なければ -1）
const pawnMin = new Int8Array(8);  // 白のポーンの、列ごとの一番下の段（なければ 8）
const pawnCount = [new Int8Array(8), new Int8Array(8)];

// 勝ち方ごとの点：中央までの歩数（王を中央へ）と、王手をかけた回数（王手3回）
const HILL_BONUS = [0, 180, 70, 20, 0, 0, 0, 0];
const CHECK_BONUS = [0, 120, 320, 0];
const HILL_SQUARES = [3 * 16 + 3, 3 * 16 + 4, 4 * 16 + 3, 4 * 16 + 4];
const hillDistance = (sq) => Math.max(3 - (sq & 7), (sq & 7) - 4, 3 - (sq >> 4), (sq >> 4) - 4, 0);

// アトミック：王のまわりの危なさ。隣の自分の駒は爆発の足場になり、相手に狙われていれば特に危ない
function kingDanger(pos, color) {
    const king = pos.kings[color];
    if (king < 0) return 0;
    let danger = 0;
    for (const d of [1, -1, 16, -16, 17, 15, -17, -15]) {
        const sq = king + d;
        const p = sq & 0x88 || sq < 0 ? 0 : pos.board[sq];
        if (!p || (p >> 3) !== color) continue;
        danger += pos.attacked(sq, color ^ 1) ? 70 : 8;
    }
    return danger;
}

// どちらかの王から2マス以内か
const nearKing = (pos, sq) => pos.kings.some(k => Math.abs((sq & 7) - (k & 7)) <= 2 && Math.abs((sq >> 4) - (k >> 4)) <= 2);

// 手番の側の王が、次の1手で中央に着けるか
function canStepToHill(pos) {
    const king = pos.kings[pos.turn];
    if (hillDistance(king) !== 1) return false;
    for (const sq of HILL_SQUARES) {
        if (Math.max(Math.abs((sq & 7) - (king & 7)), Math.abs((sq >> 4) - (king >> 4))) !== 1) continue;
        const p = pos.board[sq];
        if (p && (p >> 3) === pos.turn) continue;
        if (pos.make(encodeMove(king, sq))) {
            pos.unmake();
            return true;
        }
    }
    return false;
}

// 駒の位置の表の添え字。rel は自分の側から数えた段。小さい盤は 8×8 の表に引き伸ばす（ポーンは昇格の段をそろえる）
function tableIndex(size, type, rel, file) {
    if (size === 8) return (7 - rel) * 8 + file;
    const row = type === PAWN ? rel + 8 - size : Math.round(rel * 7 / (size - 1));
    return (7 - row) * 8 + Math.round(file * 7 / (size - 1));
}

// 駒の位置の表の添え字を、盤の大きさ・色ごとに先に作っておく（[色][種類 × 128 + マス]）
const tableIndexes = new Map();
function indexesOf(size) {
    let found = tableIndexes.get(size);
    if (found) return found;
    found = [new Int8Array(8 * 128), new Int8Array(8 * 128)];
    for (let type = PAWN; type <= KING; type++) {
        for (let rank = 0; rank < size; rank++) {
            for (let file = 0; file < size; file++) {
                const at = type * 128 + rank * 16 + file;
                found[0][at] = tableIndex(size, type, rank, file);
                found[1][at] = tableIndex(size, type, size - 1 - rank, file);
            }
        }
    }
    tableIndexes.set(size, found);
    return found;
}
const shapeSquares = new Uint8Array(64);   // 形を見る駒（ポーンとルーク）のマス

// 王の競走：王が進んだ段の点と、次の段で進める升の数
const RACE_BONUS = [0, 70, 160, 270, 400, 560, 760, 1100];
function raceScore(pos, color) {
    const king = pos.kings[color];
    const rank = king >> 4;
    let open = 0;
    if (rank < 7) {
        for (const d of [15, 16, 17]) {
            const to = king + d;
            if (to & 0x88) continue;
            const p = pos.board[to];
            if (p && (p >> 3) === color) continue;
            if (!pos.attacked(to, color ^ 1)) open++;
        }
    }
    return RACE_BONUS[rank] + (rank < 7 ? (open ? open * 25 : -60) : 0);
}

function evaluateRace(pos) {
    let score = raceScore(pos, WHITE) - raceScore(pos, BLACK);
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) {
            sq += 7;
            continue;
        }
        const p = pos.board[sq];
        const type = p & 7;
        if (!p || type === KING) continue;
        // 位置の点は、真ん中へ出る向き（ナイトとクイーンの表は上下で同じ）
        const value = VALUE[type] * 0.6 + PST_MG[KNIGHT][(7 - (sq >> 4)) * 8 + (sq & 7)] / 4;
        score += p < 8 ? value : -value;
    }
    score = Math.round(score) || 0;
    return (pos.turn === WHITE ? score : -score) + 10;
}

// 王の競走の、手番の側から見た決着の点（決まっていなければ null）
function raceMate(pos, ply) {
    const result = pos.raceResult();
    if (result === null) return null;
    if (result === 'draw') return 0;
    return result === pos.turn ? MATE - ply : -MATE + ply;
}

// 手番の側から見た点（センチポーン）
export function evaluate(pos) {
    if (pos.racing) return evaluateRace(pos);
    const size = pos.size;
    const b = pos.board;
    let mgW = 0; let mgB = 0; let egW = 0; let egB = 0;
    let phase = 0;
    let bishopsW = 0; let bishopsB = 0;
    let matW = 0; let matB = 0;
    let pawnsW = 0; let pawnsB = 0;
    pawnMax.fill(-1);
    pawnMin.fill(8);
    pawnCount[0].fill(0);
    pawnCount[1].fill(0);
    const indexes = indexesOf(size);
    const indexW = indexes[0];
    const indexB = indexes[1];
    let shapes = 0;
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) {
            sq += 7;
            continue;
        }
        const p = b[sq];
        if (!p) continue;
        const type = p & 7;
        const rank = sq >> 4;
        const file = sq & 7;
        phase += PHASE[type];
        if (type === PAWN || type === ROOK) shapeSquares[shapes++] = sq;
        if (p < 8) {
            const idx = indexW[type * 128 + sq];
            mgW += VALUE[type] + PST_MG[type][idx];
            egW += VALUE_EG[type] + PST_EG[type][idx];
            if (type === PAWN) {
                pawnsW++;
                pawnCount[0][file]++;
                if (rank < pawnMin[file]) pawnMin[file] = rank;
            } else if (type !== KING) {
                matW += VALUE[type];
                if (type === BISHOP) bishopsW++;
            }
        } else {
            const idx = indexB[type * 128 + sq];
            mgB += VALUE[type] + PST_MG[type][idx];
            egB += VALUE_EG[type] + PST_EG[type][idx];
            if (type === PAWN) {
                pawnsB++;
                pawnCount[1][file]++;
                if (rank > pawnMax[file]) pawnMax[file] = rank;
            } else if (type !== KING) {
                matB += VALUE[type];
                if (type === BISHOP) bishopsB++;
            }
        }
    }
    if (bishopsW >= 2) { mgW += 30; egW += 45; }
    if (bishopsB >= 2) { mgB += 30; egB += 45; }
    if (pos.drops) {
        // 持ち駒は、どこにでも打てるので、盤の上の駒より少し高く見る
        for (const type of DROP_TYPES) {
            const w = pos.pocket[WHITE][type] * VALUE[type] * 1.1;
            const bk = pos.pocket[BLACK][type] * VALUE[type] * 1.1;
            mgW += w; egW += w;
            mgB += bk; egB += bk;
        }
    }

    // ポーンの形（二重・孤立・通ったポーン）とルークの列
    for (let i = 0; i < shapes; i++) {
        const sq = shapeSquares[i];
        const p = b[sq];
        const type = p & 7;
        const rank = sq >> 4;
        const file = sq & 7;
        if (type === PAWN) {
            const white = p < 8;
            const counts = pawnCount[white ? 0 : 1];
            const isolated = (file === 0 || !counts[file - 1]) && (file === 7 || !counts[file + 1]);
            let pen = isolated ? 12 : 0;
            if (counts[file] > 1) pen += 10;
            let passed = true;
            for (let f = Math.max(0, file - 1); f <= Math.min(7, file + 1); f++) {
                if (white ? pawnMax[f] > rank : pawnMin[f] < rank) {
                    passed = false;
                    break;
                }
            }
            const bonus = passed ? PASSED[(white ? rank : size - 1 - rank) + 8 - size] : 0;
            if (white) {
                mgW += (bonus >> 1) - pen;
                egW += bonus - pen;
            } else {
                mgB += (bonus >> 1) - pen;
                egB += bonus - pen;
            }
        } else if (type === ROOK) {
            const own = pawnCount[p < 8 ? 0 : 1][file];
            const other = pawnCount[p < 8 ? 1 : 0][file];
            const bonus = own ? 0 : other ? 10 : 20;
            if (p < 8) mgW += bonus;
            else mgB += bonus;
        }
    }

    if (phase > 24) phase = 24;
    let score = ((mgW - mgB) * phase + (egW - egB) * (24 - phase)) / 24;

    // 駒が少ない終盤：勝っている側は、相手のキングを隅へ追い、自分のキングを近づける
    const diff = (matW + pawnsW * 100) - (matB + pawnsB * 100);
    if (!pos.drops && phase <= 8 && Math.abs(diff) >= 300) {
        const strong = diff > 0 ? WHITE : BLACK;
        const loser = pos.kings[strong ^ 1];
        const winnerKing = pos.kings[strong];
        const lf = loser & 7; const lr = loser >> 4;
        const near = (size - 1) >> 1;
        const far = size >> 1;
        const center = Math.max(near - lf, lf - far) + Math.max(near - lr, lr - far);
        const dist = Math.abs(lf - (winnerKing & 7)) + Math.abs(lr - (winnerKing >> 4));
        const mop = center * 10 + (14 - dist) * 4;
        score += strong === WHITE ? mop : -mop;
    }
    // ポーンがなく、残りが小駒1つ分しか多くない側は勝てない
    if (!pos.goal && !pos.drops) {
        if (score > 0 && pawnsW === 0 && matW - matB <= 330) score /= 8;
        if (score < 0 && pawnsB === 0 && matB - matW <= 330) score /= 8;
    } else if (pos.goal === 'hill') {
        score += HILL_BONUS[hillDistance(pos.kings[WHITE])] - HILL_BONUS[hillDistance(pos.kings[BLACK])];
    } else if (pos.goal === 'atomic') {
        score += kingDanger(pos, BLACK) - kingDanger(pos, WHITE);
    } else if (pos.goal === 'threecheck') {
        score += CHECK_BONUS[pos.checks[WHITE]] - CHECK_BONUS[pos.checks[BLACK]];
    }

    score = Math.round(score);
    // 2手指しは、手番の初め（このあと2回指せる）のほうが大きく得
    return (pos.turn === WHITE ? score : -score) + (pos.double && !pos.second ? 60 : 10);
}

// ---- 読み ----

const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

class Searcher {
    constructor() {
        this.ttHi = new Int32Array(TT_SIZE);
        this.ttDepth = new Int8Array(TT_SIZE);
        this.ttFlag = new Uint8Array(TT_SIZE);
        this.ttScore = new Int32Array(TT_SIZE);
        this.ttMove = new Int32Array(TT_SIZE);
        this.killers = new Int32Array(MAX_PLY * 2 + 4);
        this.history = new Int32Array(16 * 128);
        this.moveBuf = Array.from({ length: MAX_PLY + 2 }, () => []);
        this.scoreBuf = Array.from({ length: MAX_PLY + 2 }, () => new Int32Array(512));   // 打つ手があると256を超える
        this.keysLo = new Int32Array(1024);
        this.keysHi = new Int32Array(1024);
    }

    reset(pos, gameKeys, opt) {
        this.pos = pos;
        this.ttFlag.fill(0);
        this.killers.fill(0);
        this.history.fill(0);
        this.nodes = 0;
        this.limit = opt.nodeLimit ?? 100000;
        this.deadline = Date.now() + (opt.maxMs ?? 8000);
        this.abort = false;
        this.quiesceCap = MAX_PLY;   // 取り合いを読む深さの上限
        // 小さい盤は手が詰まりやすいので、手番を渡す読み（ヌルムーブ）はしない
        this.nullMove = opt.nullMove !== false && pos.size === 8 && !pos.atomic && !pos.double && !pos.racing;   // 爆発は、手番を渡すと読み違える（2手指しも使わない）
        // ここまでの局面の指紋（最後が今の局面）
        this.keyCount = 0;
        const start = Math.max(0, gameKeys.length - 512);
        for (let i = start; i < gameKeys.length; i++) {
            this.keysLo[this.keyCount] = gameKeys[i][0];
            this.keysHi[this.keyCount] = gameKeys[i][1];
            this.keyCount++;
        }
    }

    tick() {
        if (++this.nodes > this.limit || ((this.nodes & 4095) === 0 && Date.now() > this.deadline)) {
            this.abort = true;
            return true;
        }
        return false;
    }

    pushKey() {
        this.keysLo[this.keyCount] = this.pos.hashLo;
        this.keysHi[this.keyCount] = this.pos.hashHi;
        this.keyCount++;
    }

    // 同じ局面が前にあったか（駒を取るかポーンを動かすまでの範囲。同じ手番の局面だけ）
    repeated() {
        const pos = this.pos;
        const last = this.keyCount - 1;
        const stop = Math.max(0, last - pos.halfmove);
        // 2手指しは、手番が交互にならないので、1つずつ比べる（手番の状態は指紋に入っている）
        const step = pos.double ? 1 : 2;
        for (let i = last - step; i >= stop; i -= step) {
            if (this.keysLo[i] === pos.hashLo && this.keysHi[i] === pos.hashHi) return true;
        }
        return false;
    }

    // 駒が足りない引き分け（勝ち方で変わる。game.js の deadMaterial と同じ）
    dead() {
        const pos = this.pos;
        if (pos.goal === 'hill' || pos.drops || pos.racing) return false;
        return pos.goal === 'threecheck' || pos.atomic ? pos.bareKing() : pos.insufficientMaterial();
    }

    orderMoves(moves, scores, ply, ttMove) {
        const b = this.pos.board;
        const k1 = this.killers[ply * 2];
        const k2 = this.killers[ply * 2 + 1];
        for (let i = 0; i < moves.length; i++) {
            const m = moves[i];
            if (m === ttMove) {
                scores[i] = 1000000;
                continue;
            }
            const to = moveTo(m);
            if (isDrop(m)) {
                scores[i] = m === k1 ? 90000 : m === k2 ? 80000 : this.history[pieceOf(this.pos.turn, dropType(m)) * 128 + to];
                continue;
            }
            const victim = moveFlag(m) === FLAG_EP ? PAWN : (b[to] & 7);
            const promo = movePromo(m);
            if (victim || promo) {
                scores[i] = 100000 + VALUE[victim] * 10 - (b[moveFrom(m)] & 7) + (promo === QUEEN ? 9000 : promo ? -50000 : 0);
            } else if (m === k1) {
                scores[i] = 90000;
            } else if (m === k2) {
                scores[i] = 80000;
            } else {
                scores[i] = this.history[b[moveFrom(m)] * 128 + to];
            }
        }
    }

    // i 番目以降で一番点の高い手を i 番目に持ってくる
    pick(moves, scores, i) {
        let best = i;
        for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[best]) best = j;
        if (best !== i) {
            const m = moves[i]; moves[i] = moves[best]; moves[best] = m;
            const s = scores[i]; scores[i] = scores[best]; scores[best] = s;
        }
        return moves[i];
    }

    hasPieces(color) {
        const b = this.pos.board;
        for (let sq = 0; sq < 128; sq++) {
            if (sq & 0x88) {
                sq += 7;
                continue;
            }
            const p = b[sq];
            if (p && (p >> 3) === color && (p & 7) !== PAWN && (p & 7) !== KING) return true;
        }
        return false;
    }

    // 指したあとの局面を、指した側（mover）から見た点。2手指しで手番が変わっていなければ、符号を返さない
    child(mover, depth, alpha, beta, ply) {
        return this.pos.turn === mover ? this.negamax(depth, alpha, beta, ply, true) : -this.negamax(depth, -beta, -alpha, ply, true);
    }

    quiesce(alpha, beta, ply) {
        if (this.tick()) return 0;
        const pos = this.pos;
        if (pos.goal) {
            // 相手が勝ち方の条件を満たした・次の1手で中央に着ける
            if (pos.goalWinner() !== null) return -MATE + ply;
            if (pos.goal === 'hill' && canStepToHill(pos)) return MATE - ply - 1;
        }
        if (pos.racing) {
            const decided = raceMate(pos, ply);
            if (decided !== null) return decided;
            // 次の1手で着ける：黒の番なら勝ちか引き分け。白の番は、黒がすぐ追いつけないときだけ勝ち
            if (pos.canReachGoal()) {
                if (pos.turn === BLACK) return (pos.kings[WHITE] >> 4) === 7 ? 0 : MATE - ply - 1;
                if ((pos.kings[BLACK] >> 4) < 6) return MATE - ply - 1;
            }
        }
        const stand = evaluate(pos);
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        if (ply >= this.quiesceCap) return stand;
        const moves = this.moveBuf[ply];
        moves.length = 0;
        pos.generate(moves, true);
        const scores = this.scoreBuf[ply];
        this.orderMoves(moves, scores, ply, 0);
        const b = pos.board;
        for (let i = 0; i < moves.length; i++) {
            const m = this.pick(moves, scores, i);
            // 取っても届かない手は読まない（デルタの枝刈り）
            // 爆発は、取る駒1つより大きく得することがあるので、枝刈りしない
            if (!movePromo(m) && !pos.atomic) {
                const victim = moveFlag(m) === FLAG_EP ? PAWN : (b[moveTo(m)] & 7);
                if (stand + VALUE[victim] + 200 < alpha) continue;
            }
            const mover = pos.turn;
            if (!pos.make(m)) continue;
            const score = pos.turn === mover ? this.quiesce(alpha, beta, ply + 1) : -this.quiesce(-beta, -alpha, ply + 1);
            pos.unmake();
            if (this.abort) return 0;
            if (score >= beta) return score;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    negamax(depth, alpha, beta, ply, allowNull) {
        const pos = this.pos;
        if (ply > 0) {
            if (pos.goal && pos.goalWinner() !== null) return -MATE + ply;
            if (pos.racing) {
                const decided = raceMate(pos, ply);
                if (decided !== null) return decided;
            }
            if (pos.halfmove >= 100 || this.repeated() || this.dead()) return 0;
            // これより良い・悪いメイトはない
            const mateAlpha = Math.max(alpha, -MATE + ply);
            const mateBeta = Math.min(beta, MATE - ply - 1);
            if (mateAlpha >= mateBeta) return mateAlpha;
        }
        const inCheck = pos.inCheck();
        if (inCheck) depth++;
        if (depth <= 0) return this.quiesce(alpha, beta, ply);
        if (this.tick()) return 0;
        if (ply >= MAX_PLY) return evaluate(pos);

        const slot = pos.hashLo & TT_MASK;
        let ttMove = 0;
        if (this.ttFlag[slot] && this.ttHi[slot] === pos.hashHi) {
            ttMove = this.ttMove[slot];
            if (ply > 0 && this.ttDepth[slot] >= depth) {
                let s = this.ttScore[slot];
                if (s > MATE - 200) s -= ply;
                else if (s < -MATE + 200) s += ply;
                const flag = this.ttFlag[slot];
                if (flag === EXACT || (flag === LOWER && s >= beta) || (flag === UPPER && s <= alpha)) return s;
            }
        }

        const pv = beta - alpha > 1;
        // 手番を渡しても相手が届かないなら、深く読まずに切る（ヌルムーブ。駒が少ないときはツークツワンクがあるのでしない）
        if (this.nullMove && allowNull && !pv && !inCheck && depth >= 3 && Math.abs(beta) < MATE - 200
            && this.hasPieces(pos.turn) && evaluate(pos) >= beta) {
            pos.makeNull();
            this.pushKey();
            const score = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
            this.keyCount--;
            pos.unmakeNull();
            if (this.abort) return 0;
            if (score >= beta) return beta;
        }

        const moves = this.moveBuf[ply];
        moves.length = 0;
        pos.generate(moves);
        const scores = this.scoreBuf[ply];
        this.orderMoves(moves, scores, ply, ttMove);
        const alphaStart = alpha;
        let best = -INF;
        let bestMove = 0;
        let legal = 0;
        const b = pos.board;
        for (let i = 0; i < moves.length; i++) {
            const m = this.pick(moves, scores, i);
            const drop = isDrop(m);
            // 打つ手は数が多いので、浅い所では王のまわりだけ読む
            if (drop && ply > 0 && depth <= 1 && !inCheck && legal && !nearKing(pos, moveTo(m))) continue;
            const quiet = drop || (!b[moveTo(m)] && !movePromo(m) && moveFlag(m) !== FLAG_EP);
            const piece = drop ? pieceOf(pos.turn, dropType(m)) : b[moveFrom(m)];
            const mover = pos.turn;
            if (!pos.make(m)) continue;
            legal++;
            this.pushKey();
            let score;
            if (legal === 1) {
                score = this.child(mover, depth - 1, alpha, beta, ply + 1);
            } else {
                const givesCheck = pos.inCheck();
                const reduce = !pos.double && depth >= 3 && legal > 3 && quiet && !inCheck && !givesCheck
                    && m !== this.killers[ply * 2] && m !== this.killers[ply * 2 + 1] ? 1 + (legal > 10 && depth >= 5 ? 1 : 0) : 0;
                score = this.child(mover, depth - 1 - reduce, alpha, alpha + 1, ply + 1);
                if (score > alpha && reduce) score = this.child(mover, depth - 1, alpha, alpha + 1, ply + 1);
                if (score > alpha && score < beta) score = this.child(mover, depth - 1, alpha, beta, ply + 1);
            }
            this.keyCount--;
            pos.unmake();
            if (this.abort) return 0;
            if (score > best) {
                best = score;
                bestMove = m;
                if (ply === 0) this.rootBest = m;
            }
            if (score > alpha) alpha = score;
            if (alpha >= beta) {
                if (quiet) {
                    if (this.killers[ply * 2] !== m) {
                        this.killers[ply * 2 + 1] = this.killers[ply * 2];
                        this.killers[ply * 2] = m;
                    }
                    const h = piece * 128 + moveTo(m);
                    this.history[h] = Math.min(70000, this.history[h] + depth * depth);
                }
                break;
            }
        }
        if (!legal) return inCheck ? -MATE + ply : 0;

        let stored = best;
        if (stored > MATE - 200) stored += ply;
        else if (stored < -MATE + 200) stored -= ply;
        this.ttHi[slot] = pos.hashHi;
        this.ttDepth[slot] = Math.min(depth, 127);
        this.ttFlag[slot] = best >= beta ? LOWER : best > alphaStart ? EXACT : UPPER;
        this.ttScore[slot] = stored;
        this.ttMove[slot] = bestMove;
        return best;
    }

    // 根の手を1つずつ、全幅で読んで正確な点を出す（弱い CPU が「ほどほどに良い手」を選ぶため）
    scoreAll(depth, rootMoves) {
        const pos = this.pos;
        const out = [];
        for (const m of rootMoves) {
            const mover = pos.turn;
            pos.make(m);
            this.pushKey();
            const score = this.child(mover, depth - 1, -INF, INF, 1);
            this.keyCount--;
            pos.unmake();
            if (this.abort) return null;
            out.push({ move: m, score });
        }
        return out;
    }
}

let shared = null;

/**
 * 読む。pos は読みの間だけ書き換えて、元に戻す
 * opt: { maxDepth, nodeLimit, maxMs, scoreAll（根の手すべての正確な点を返す）, nullMove }
 * gameKeys: ここまでの局面の指紋 [[lo, hi], ...]（最後が今の局面）
 * 返り値: { move, score, depth, nodes, scored }（手がなければ move は 0）
 */
export function search(pos, opt = {}, gameKeys = [[pos.hashLo, pos.hashHi]]) {
    shared ??= new Searcher();
    const s = shared;
    s.reset(pos, gameKeys, opt);
    const rootMoves = pos.legalMoves();
    const result = { move: rootMoves[0] ?? 0, score: 0, depth: 0, nodes: 0, scored: null };
    if (!rootMoves.length) return result;
    const maxDepth = opt.maxDepth ?? 4;
    for (let depth = 1; depth <= maxDepth; depth++) {
        if (opt.scoreAll) {
            const scored = s.scoreAll(depth, rootMoves);
            if (!scored) break;
            scored.sort((a, b) => b.score - a.score);
            // 次の深さは、良かった順に読む
            rootMoves.splice(0, rootMoves.length, ...scored.map(x => x.move));
            Object.assign(result, { move: scored[0].move, score: scored[0].score, depth, scored });
        } else {
            s.rootBest = 0;
            const score = s.negamax(depth, -INF, INF, 0, false);
            if (s.abort) break;
            Object.assign(result, { move: s.rootBest || result.move, score, depth });
        }
        if (Math.abs(result.score) > MATE - 200) break;
    }
    // ポーンの大軍などは取り合いが長く、深さ1も読み切れないことがある。そのままだと最初の手を指すので、取り合いを短くして読み直す
    if (!result.depth) {
        s.reset(pos, gameKeys, opt);
        s.quiesceCap = 4;
        const scored = s.scoreAll(1, rootMoves);
        if (scored) {
            scored.sort((a, b) => b.score - a.score);
            Object.assign(result, { move: scored[0].move, score: scored[0].score, depth: 1, scored: opt.scoreAll ? scored : null });
        }
    }
    result.nodes = s.nodes;
    return result;
}

// 開始の局面と指した手（UCI）から、今の局面と、ここまでの局面の指紋を作る
export function positionFrom(startFen, uciMoves, goal = null, drops = false, double = false, racing = false, progressive = false) {
    const pos = new Position(startFen, { goal: goal === 'standard' ? null : goal, drops, double, racing, progressive });
    const keys = [[pos.hashLo, pos.hashHi]];
    for (const uci of uciMoves) {
        const m = findMove(pos.legalMoves(), uci.slice(0, 2), uci.slice(2, 4), uci.slice(4));
        if (m === null) throw new Error(`再現できない手です: ${uci}`);
        pos.makeUnchecked(m);
        keys.push([pos.hashLo, pos.hashHi]);
    }
    pos.sp = 0; // 戻す必要はないので、戻すための記録を空にする
    return { pos, keys };
}

