/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は rules.js と同じ（25要素。0 空き／1 ヤギ／2 トラ）。手も rules.js の goatMoves・tigerMoves を使い、盤に反映する・戻すを1手ずつ行う
 *
 * 評価（トラから見て出し、ヤギの番なら符号を逆にする。大きいほどトラが有利）
 * - 取った数：ヤギ1頭につき 150（5頭で勝ち）
 * - 動ける先：トラが歩ける点の数。動けないトラ（歩けも飛べもしない）は大きく減点（ヤギは、トラを閉じ込めれば勝ち）
 * - 取れる手：いま飛び越せるヤギの数（トラの番なら重く、ヤギの番でも狙われている印として軽く加点）
 * - 手元のヤギ：まだ置けるヤギが残っているほど、ヤギは自由に手を打てる（置く手は取られない場所を選べる）ので、ヤギに少し加点
 *
 * 探索：アルファベータ法（ネガマックス）。番が来た側が動けなければ、その側の負け。トラが CAPTURE_WIN 頭取れば、トラの勝ち。
 * 読む量は深さと探索する節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { POINTS, GOAT, TIGER, EMPTY, GOAT_SIDE, TIGER_SIDE, CAPTURE_WIN, CELLS, goatMoves, tigerMoves, applyMove, undoMove, topology } from './rules.js';

export const WIN = 100000;
const CAP_VAL = 150;

const T = topology();

class Search {
    constructor(board, inHand, captured, nodeLimit = Infinity) {
        this.b = Int8Array.from(board);
        this.inHand = inHand;
        this.captured = captured;
        this.nodes = 0;
        this.limit = nodeLimit;
        this.aborted = false;
    }

    gen(side) {
        const list = side === GOAT_SIDE ? goatMoves(this.b, this.inHand) : tigerMoves(this.b);
        if (side === TIGER_SIDE) list.sort((x, y) => (y.over >= 0 ? 1 : 0) - (x.over >= 0 ? 1 : 0));
        return list;
    }

    make(move, side) {
        const piece = applyMove(this.b, move, side);
        if (move.kind === 'place') this.inHand--;
        if (move.over >= 0) this.captured++;
        return piece;
    }

    unmake(move, side, piece) {
        undoMove(this.b, move, piece);
        if (move.kind === 'place') this.inHand++;
        if (move.over >= 0) this.captured--;
    }

    // トラから見た評価。turn：いま動く側
    evalTiger(turn) {
        const { b } = this;
        let score = CAP_VAL * this.captured;
        let steps = 0;
        let jumps = 0;
        let trapped = 0;
        for (const sq of POINTS) {
            if (b[sq] !== TIGER) continue;
            let mobile = 0;
            for (const s of T.steps[sq]) if (b[s.to] === EMPTY) { steps++; mobile++; }
            for (const j of T.jumps[sq]) if (b[j.over] === GOAT && b[j.land] === EMPTY) { jumps++; mobile++; }
            if (!mobile) trapped++;
        }
        score += 9 * steps - 60 * trapped;
        score += (turn === TIGER_SIDE ? 70 : 38) * jumps;
        score -= 3 * this.inHand;
        return score;
    }

    evaluate(side) {
        const v = this.evalTiger(side);
        return side === TIGER_SIDE ? v : -v;
    }

    search(side, depth, alpha, beta, ply) {
        if (++this.nodes > this.limit) {
            this.aborted = true;
            return 0;
        }
        // トラが取りきった（直前に動いたのはトラ。いま動く側はヤギ）
        if (this.captured >= CAPTURE_WIN) return -(WIN - ply);
        const moves = this.gen(side);
        if (!moves.length) return -(WIN - ply);
        if (depth <= 0) return this.evaluate(side);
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

// side の番の局面を読んで、手の点を出す。{ scored: [{ move, score }], nodes }
// state: { board, inHand, captured }
// opt: depth（読む手数。0 なら静的な評価だけ）、exact（true なら、すべての手を同じ窓で読み、点を正確に出す）、
//      nodeLimit（探索する節の数の上限。深さを 1 から増やしながら読み、上限を超えたら、最後に読み切れた深さの結果を返す）
export function analyze({ board, inHand, captured }, side, { depth = 1, exact = true, nodeLimit = Infinity } = {}) {
    const s = new Search(board, inHand, captured, nodeLimit);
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
            if (s.captured >= CAPTURE_WIN) score = WIN;
            else score = -s.search(3 - side, d - 1 < 0 ? 0 : d - 1, -Infinity, exact ? Infinity : -alpha, 1);
            s.unmake(mv, side, piece);
            if (s.aborted) break;
            if (score > alpha) alpha = score;
            scored.push({ move: mv, score });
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
        result = rootMoves.map(mv => ({ move: mv, score: 0 }));
    }
    return { scored: result, nodes: s.nodes };
}

export { CELLS };
