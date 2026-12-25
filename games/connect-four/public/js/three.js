/**
 * 3人の四目並べの CPU（DOM に依存しない）
 * コマの色は 1→2→3→1 の順に打つ。だれかが4つ並べたら、その色の勝ち
 *
 * - やさしい：自分の4つ目は置く。ほかは、ほとんど無作為
 * - ふつう：自分の4つ目・次の人の4つ目を止める（ときどき見落とす）。あとは、1手ぶんの点と迷いで選ぶ
 * - つよい：3人とも自分の点を上げる手を選ぶと考えて先を読む（局面の数で打ち切り、時間は使わない）
 */

import { dropRow, cellOf } from './rules.js';

const WIN = 1e6;
const VALUE = [0, 1, 8, 60, 0];   // 1色だけの4マスの列にある数ごとの点
const layouts = new Map();

// 盤の大きさごとの、4マスの列と、マスが入っている列の一覧
function layoutOf(cols, rows) {
    const key = `${cols}x${rows}`;
    if (layouts.has(key)) return layouts.get(key);
    const cellWindows = Array.from({ length: cols * rows }, () => []);
    let count = 0;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
                const endR = r + dr * 3;
                const endC = c + dc * 3;
                if (endR < 0 || endR >= rows || endC < 0 || endC >= cols) continue;
                for (let i = 0; i < 4; i++) cellWindows[cellOf(r + dr * i, c + dc * i, cols)].push(count);
                count++;
            }
        }
    }
    const order = Array.from({ length: cols }, (_, col) => col).sort((a, b) => Math.abs(a - (cols - 1) / 2) - Math.abs(b - (cols - 1) / 2) || a - b);
    const layout = { cols, rows, cellWindows, count, order };
    layouts.set(key, layout);
    return layout;
}

export const nextColor = (color) => (color % 3) + 1;

class Position {
    constructor(board, cols, rows) {
        this.layout = layoutOf(cols, rows);
        this.board = board.slice();
        this.counts = new Uint8Array(this.layout.count * 4);   // 列ごとに、[1色目, 2色目, 3色目] の数
        this.score = [0, 0, 0, 0];
        this.filled = 0;
        board.forEach((color, sq) => { if (color) this.add(sq, color, 1); });
    }

    // 列 w の点を、持ち主の色の合計に足し引きする（2色以上が入った列は0点）
    tally(w, sign) {
        const a = this.counts[w * 4 + 1];
        const b = this.counts[w * 4 + 2];
        const c = this.counts[w * 4 + 3];
        if (a && !b && !c) this.score[1] += sign * VALUE[a];
        else if (b && !a && !c) this.score[2] += sign * VALUE[b];
        else if (c && !a && !b) this.score[3] += sign * VALUE[c];
    }

    add(sq, color, delta) {
        for (const w of this.layout.cellWindows[sq]) {
            this.tally(w, -1);
            this.counts[w * 4 + color] += delta;
            this.tally(w, 1);
        }
        this.filled += delta;
    }

    landing(col) {
        const row = dropRow(this.board, col);
        return row < 0 ? -1 : cellOf(row, col, this.layout.cols);
    }

    // sq に color を置くと4つ並ぶか
    completes(sq, color) {
        return this.layout.cellWindows[sq].some(w => this.counts[w * 4 + color] === 3);
    }

    canWin(color) {
        return this.layout.order.some(col => {
            const sq = this.landing(col);
            return sq >= 0 && this.completes(sq, color);
        });
    }

    place(sq, color) {
        this.board[sq] = color;
        this.add(sq, color, 1);
    }

    lift(sq, color) {
        this.board[sq] = 0;
        this.add(sq, color, -1);
    }

    columns() {
        return this.layout.order.filter(col => this.landing(col) >= 0);
    }
}

// root の色から見た点。次の人ほど先に打つので、重く見る
function evaluate(position, root) {
    const second = nextColor(root);
    return position.score[root] * 1.2 - position.score[second] * 0.8 - position.score[nextColor(second)] * 0.6;
}

// 色ごとの点の組 [0, 1色目, 2色目, 3色目]。勝ちが決まれば、勝った色だけを大きくする
const decided = (winner, ply) => [0, 1, 2, 3].map(c => (c === winner ? WIN - ply : ply - WIN));

// 3人とも「自分の点がいちばん高くなる手」を選ぶと考えて読む。color は次に打つ色
function search(position, color, depth, ply, budget) {
    if (position.filled === position.board.length) return [0, 0, 0, 0];
    if (position.canWin(color)) return decided(color, ply);
    if (depth <= 0 || --budget.nodes < 0) return [0, evaluate(position, 1), evaluate(position, 2), evaluate(position, 3)];
    let best = null;
    for (const col of position.layout.order) {
        const sq = position.landing(col);
        if (sq < 0) continue;
        position.place(sq, color);
        const value = search(position, nextColor(color), depth - 1, ply + 1, budget);
        position.lift(sq, color);
        if (!best || value[color] > best[color]) best = value;
        if (best[color] >= WIN - ply - 3) break;
    }
    return best;
}

export const THREE_LEVELS = {
    easy: { random: 0.85 },
    normal: { block: 0.8, noise: 12 },
    strong: { maxDepth: 6, nodeLimit: 30000 }
};

// 深さを1つずつ増やして読み、読み切れた深さの点で選ぶ
function deepest(position, color, opt) {
    const columns = position.columns();
    let result = null;
    const budget = { nodes: opt.nodeLimit };
    for (let depth = 2; depth <= opt.maxDepth; depth++) {
        const scored = [];
        for (const col of columns) {
            const sq = position.landing(col);
            position.place(sq, color);
            const score = search(position, nextColor(color), depth - 1, 1, budget)[color];
            position.lift(sq, color);
            scored.push({ col, score });
        }
        if (budget.nodes < 0 && result) break;
        result = scored;
        if (budget.nodes < 0 || scored.every(s => Math.abs(s.score) > WIN / 2)) break;
    }
    return result;
}

// board の局面で color が落とす列（落とせる列がなければ null）
export function chooseColumn(board, cols, rows, color, level, random) {
    const position = new Position(board, cols, rows);
    const columns = position.columns();
    if (!columns.length) return null;
    const pick = (list) => list[Math.floor(random() * list.length)];
    const wins = (col, c) => position.completes(position.landing(col), c);
    const win = columns.find(col => wins(col, color));
    if (win !== undefined) return win;
    const opt = THREE_LEVELS[level] ?? THREE_LEVELS.normal;
    if (opt.random !== undefined && random() < opt.random) return pick(columns);
    const threat = columns.find(col => wins(col, nextColor(color)));
    if (opt.maxDepth) {
        const scored = deepest(position, color, opt);
        const best = Math.max(...scored.map(s => s.score));
        // どれも負けるときは、次の人の4つ目は止めておく
        if (best < -WIN / 2 && threat !== undefined) return threat;
        return pick(scored.filter(s => s.score === best)).col;
    }
    if (threat !== undefined && random() < (opt.block ?? 1)) return threat;
    let chosen = null;
    let bestValue = -Infinity;
    for (const col of columns) {
        const sq = position.landing(col);
        position.place(sq, color);
        let value = evaluate(position, color) + random() * (opt.noise ?? 40);
        if (position.canWin(nextColor(color))) value -= 1000;
        position.lift(sq, color);
        if (value > bestValue) {
            bestValue = value;
            chosen = col;
        }
    }
    return chosen;
}
