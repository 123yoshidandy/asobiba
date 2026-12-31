/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は rules.js と同じ（49要素。0 空き／1 がちょう／2 きつね）。手も rules.js の foxMoves・gooseMoves を使い、盤に反映する・戻すを1手ずつ行う
 *
 * 評価（きつねから見て出し、がちょうの番なら符号を逆にする。大きいほどきつねが有利）
 * - 取った数：がちょう1羽につき 150（残りが少ないほどきつねが有利）
 * - 広がり：きつねが空き点だけをたどって行ける点の数（少ないほど囲まれている）と、1歩で動ける先の数
 * - 前進：がちょうが上へ進むほどがちょうに加点（ただし進みすぎて、きつねの後ろに回られた羽は、もう囲みに使えないので減点）
 * - 取れる羽：きつねの番なら、いま取れる最多の数を加点。がちょうの番なら、きつねが2羽以上同時に狙える羽は減点
 *
 * 探索：アルファベータ法（ネガマックス）。きつねが動けなければ、がちょうの勝ち。がちょうが MIN_GEESE 羽より少なければ、きつねの勝ち。
 * 読む量は深さと探索する節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { POINTS, GOOSE, FOX, EMPTY, FOX_SIDE, GEESE_SIDE, MIN_GEESE, rowOf, foxMoves, gooseMoves, foxCanMove, applyMove, undoMove, topology, CELLS } from './rules.js';

export const WIN = 100000;
const G_VAL = 150;

const ROW = Int8Array.from({ length: CELLS }, (_, sq) => Math.floor(sq / 7));

class Search {
    constructor(board, variant, nodeLimit = Infinity) {
        this.b = Int8Array.from(board);
        this.variant = variant;
        this.t = topology(variant);
        this.nodes = 0;
        this.limit = nodeLimit;
        this.aborted = false;
        this.geese = 0;
        this.fox = -1;
        for (const sq of POINTS) {
            if (this.b[sq] === GOOSE) this.geese++;
            else if (this.b[sq] === FOX) this.fox = sq;
        }
        this.stamp = new Int32Array(CELLS);
        this.stampId = 0;
        this.stack = new Int16Array(CELLS);
    }

    gen(side) {
        const list = side === FOX_SIDE ? foxMoves(this.b, this.variant, this.fox, true) : gooseMoves(this.b, this.variant);
        if (side === FOX_SIDE) list.sort((x, y) => y.caps.length - x.caps.length);
        else list.sort((x, y) => (y.fwd ? 1 : 0) - (x.fwd ? 1 : 0));
        return list;
    }

    make(move, side) {
        const piece = applyMove(this.b, move);
        if (side === FOX_SIDE) this.fox = move.to;
        this.geese -= move.caps.length;
        return piece;
    }

    unmake(move, side, piece) {
        undoMove(this.b, move, piece);
        if (side === FOX_SIDE) this.fox = move.from;
        this.geese += move.caps.length;
    }

    // side に打てる手があるか（読みの先端は、手を並べずにこれだけ調べる）
    canMove(side) {
        const { b, t } = this;
        if (side === FOX_SIDE) return foxCanMove(b, this.variant, this.fox);
        for (const sq of POINTS) {
            if (b[sq] !== GOOSE) continue;
            for (const s of t.gooseSteps[sq]) if (b[s.to] === EMPTY) return true;
        }
        return false;
    }

    // pos のきつねが、続けて取れる最多の数（取った駒は、その間だけ盤から外す）
    mostCaps(pos) {
        const { b, t } = this;
        let most = 0;
        for (const j of t.jumps[pos]) {
            if (b[j.over] !== GOOSE || b[j.land] !== EMPTY) continue;
            b[j.over] = EMPTY;
            const n = 1 + this.mostCaps(j.land);
            b[j.over] = GOOSE;
            if (n > most) most = n;
        }
        return most;
    }

    // きつねが空き点だけをたどって行ける点の数
    region() {
        const { b, t, fox, stamp, stack } = this;
        const id = ++this.stampId;
        let sp = 0;
        let n = 0;
        stamp[fox] = id;
        stack[sp++] = fox;
        while (sp) {
            const p = stack[--sp];
            for (const s of t.steps[p]) {
                if (b[s.to] === EMPTY && stamp[s.to] !== id) {
                    stamp[s.to] = id;
                    stack[sp++] = s.to;
                    n++;
                }
            }
        }
        return n;
    }

    // きつねから見た評価。turn：いま動く側
    evalFox(turn) {
        const { b, t, fox } = this;
        let score = -G_VAL * this.geese;
        const fr = ROW[fox];
        let adv = 0;
        let behind = 0;
        for (const sq of POINTS) {
            if (b[sq] !== GOOSE) continue;
            adv += 6 - ROW[sq];
            if (ROW[sq] < fr) behind++;
        }
        score -= 2 * adv;
        score += 18 * behind;
        // 広がりと、1歩の動ける先
        let free = 0;
        for (const s of t.steps[fox]) if (b[s.to] === EMPTY) free++;
        score += 5 * Math.min(this.region(), 24) + 6 * free;
        // 取れる羽
        let jumpable = 0;
        let best = 0;
        for (const j of t.jumps[fox]) {
            if (b[j.over] === GOOSE && b[j.land] === EMPTY) {
                jumpable++;
                if (!best) best = 1;
            }
        }
        if (turn === FOX_SIDE) {
            if (best) {
                // 連続して取れる数まで見る（読みの先端の取りを見落とさないため）
                b[fox] = EMPTY;   // 動いている間は、元の点を空きとして扱う
                const most = this.mostCaps(fox);
                b[fox] = FOX;
                score += Math.round(0.9 * G_VAL * most);
            }
        } else if (jumpable >= 2) {
            score += Math.round(0.6 * G_VAL * (jumpable - 1));
        }
        return score;
    }

    evaluate(side) {
        const v = this.evalFox(side);
        return side === FOX_SIDE ? v : -v;
    }

    search(side, depth, alpha, beta, ply) {
        if (++this.nodes > this.limit) {
            this.aborted = true;
            return 0;
        }
        if (this.geese < MIN_GEESE) return side === FOX_SIDE ? WIN - ply : -(WIN - ply);
        if (depth <= 0) return this.canMove(side) ? this.evaluate(side) : -(WIN - ply);
        const moves = this.gen(side);
        if (!moves.length) return -(WIN - ply);
        let best = -Infinity;
        const other = 3 - side;
        for (const mv of moves) {
            const piece = this.make(mv, side);
            const value = -this.search(other, depth - 1, -beta, -alpha, ply + 1);
            this.unmake(mv, side, piece);
            if (this.aborted) return 0;
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
}

// side の番の局面を読んで、手の点を出す。{ scored: [{ move, from, to, path, fwd, score }], nodes }
// opt: depth（読む手数。0 なら静的な評価だけ）、exact（true なら、すべての手を同じ窓で読み、点を正確に出す）、
//      nodeLimit（探索する節の数の上限。深さを 1 から増やしながら読み、上限を超えたら、最後に読み切れた深さの結果を返す）
export function analyze(board, variant, side, { depth = 1, exact = true, nodeLimit = Infinity } = {}) {
    const s = new Search(board, variant, nodeLimit);
    let result = null;
    let order = null;
    const rootMoves = s.gen(side);
    const first = depth > 0 && nodeLimit !== Infinity ? 1 : Math.max(depth, 1);
    for (let d = first; d <= Math.max(depth, 1); d++) {
        const moves = order ? order.map(o => o.move) : rootMoves;
        let alpha = -Infinity;
        const scored = [];
        s.aborted = false;
        for (const mv of moves) {
            const piece = s.make(mv, side);
            let score;
            if (s.geese < MIN_GEESE) score = side === FOX_SIDE ? WIN : -WIN;
            else score = -s.search(3 - side, d - 1 < 0 ? 0 : d - 1, -Infinity, exact ? Infinity : -alpha, 1);
            s.unmake(mv, side, piece);
            if (s.aborted) break;
            if (score > alpha) alpha = score;
            scored.push({ move: mv, from: mv.from, to: mv.to, path: mv.path, fwd: mv.fwd === true, caps: mv.caps.length, score });
        }
        if (s.aborted) break;
        // 次の深さは、よかった手から読む
        scored.sort((x, y) => y.score - x.score);
        result = scored;
        order = scored;
        if (scored.length && scored[0].score >= WIN - 50) break;
    }
    if (!result) {
        // 1手も読み切れなかった（上限が小さすぎる）ときは、静的な評価で並べる
        result = rootMoves.map(mv => ({ move: mv, from: mv.from, to: mv.to, path: mv.path, fwd: mv.fwd === true, caps: mv.caps.length, score: 0 }));
    }
    return { scored: result, nodes: s.nodes };
}

export { GEESE_SIDE, rowOf };
