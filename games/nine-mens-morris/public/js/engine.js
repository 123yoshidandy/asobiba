/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(24)（0 なし／1 白／2 黒）、手持ちは Int8Array(3)（添字は色）。置く・動かす・取るを1つの「手」にまとめて読む
 *   手の符号：((from * 24 + to) * 25 + rem)。from 24 は手持ちから置く、rem 24 は取らない
 * - アルファベータ法（ネガマックス）。ミルを作る手から試す
 * - 点は、駒の数の差（盤の上と手持ち）が中心。そろっているミル・あと1つでミルになる並び・動けない駒・点の使いやすさ（隣の数）を足す
 * - 深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { morrisOf } from './rules.js';

// 遊び方（駒の数）ごとの点・線は、最後の引数 v（rules.js の morrisOf。省略すると 9）

export const WIN = 100000;
const NONE = 24;
const NINE = morrisOf(9);

const decode = (code) => {
    const rem = code % 25;
    const t = (code - rem) / 25;
    const to = t % 24;
    return { from: (t - to) / 24, to, rem };
};

const countOf = (b, color) => {
    let n = 0;
    for (let pt = 0; pt < 24; pt++) if (b[pt] === color) n++;
    return n;
};

const closes = (b, to, color, from, v = NINE) => {
    const lines = v.millsAt[to];
    for (let k = 0; k < lines.length; k++) {
        const m = lines[k];
        let ok = true;
        for (let i = 0; i < 3; i++) {
            const q = m[i];
            if (q !== to && (q === from || b[q] !== color)) { ok = false; break; }
        }
        if (ok) return true;
    }
    return false;
};

const inMillAt = (b, pt, v) => {
    const color = b[pt];
    const lines = v.millsAt[pt];
    for (let k = 0; k < lines.length; k++) {
        const m = lines[k];
        if (b[m[0]] === color && b[m[1]] === color && b[m[2]] === color) return true;
    }
    return false;
};

// 取れる駒（ミルの外。すべてミルの中ならどれでも）
export function removables(b, victim, v = NINE) {
    const free = [];
    const all = [];
    for (let pt = 0; pt < 24; pt++) {
        if (b[pt] !== victim) continue;
        all.push(pt);
        if (!inMillAt(b, pt, v)) free.push(pt);
    }
    return free.length ? free : all;
}

// color の手を out に書き、数を返す（ミルを作る手が先頭に並ぶ）
export function generate(b, h, color, out, v = NINE) {
    const victim = 3 - color;
    let n = 0;
    let rems = null;
    let head = 0; // out[0..head) がミルを作る手
    const add = (from, to, mill) => {
        if (mill) {
            rems ??= removables(b, victim, v);
            if (rems.length) {
                // 先頭側に差し込む（順序は問わない）
                for (const rem of rems) {
                    out[n++] = out[head];
                    out[head++] = (from * 24 + to) * 25 + rem;
                }
                return;
            }
        }
        out[n++] = (from * 24 + to) * 25 + NONE;
    };
    const placing = h[color] > 0;
    if (placing) {
        for (const pt of v.points) if (b[pt] === 0) add(NONE, pt, closes(b, pt, color, -1, v));
    }
    if (!placing || v.early) {
        const flying = !placing && v.flying && countOf(b, color) === 3;
        for (let from = 0; from < 24; from++) {
            if (b[from] !== color) continue;
            if (flying) {
                for (const to of v.points) if (b[to] === 0) add(from, to, closes(b, to, color, from, v));
            } else {
                const around = v.neighbors[from];
                for (let k = 0; k < around.length; k++) {
                    const to = around[k];
                    if (b[to] === 0) add(from, to, closes(b, to, color, from, v));
                }
            }
        }
    }
    return n;
}

export function apply(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (from === NONE) h[color]--;
    else b[from] = 0;
    b[to] = color;
    if (rem !== NONE) b[rem] = 0;
}

export function undo(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (rem !== NONE) b[rem] = 3 - color;
    b[to] = 0;
    if (from === NONE) h[color]++;
    else b[from] = color;
}

// あと1つでミルになる並び（2つがその色で、残りが空き）と、そこへ届く駒があるか
function threats(b, h, color, v) {
    let sure = 0;
    let loose = 0;
    for (let k = 0; k < v.mills.length; k++) {
        const m = v.mills[k];
        let mine = 0;
        let gap = -1;
        for (let i = 0; i < 3; i++) {
            const s = b[m[i]];
            if (s === color) mine++;
            else if (s === 0) gap = m[i];
        }
        if (mine !== 2 || gap < 0) continue;
        let reach = h[color] > 0;
        if (!reach) {
            const around = v.neighbors[gap];
            for (let i = 0; i < around.length; i++) {
                const q = around[i];
                if (b[q] === color && !m.includes(q)) { reach = true; break; }
            }
            if (!reach && v.flying && countOf(b, color) === 3) reach = true;
        }
        if (reach) sure++;
        else loose++;
    }
    return [sure, loose];
}

// 手番 me から見た局面の点
export function evaluate(b, h, me, ply = 0, v = NINE) {
    const foe = 3 - me;
    let score = 90 * (h[me] - h[foe]);
    let blockedMe = 0;
    let blockedFoe = 0;
    let moving = h[me] === 0 && h[foe] === 0;
    let mobilityMe = 0;
    for (let pt = 0; pt < 24; pt++) {
        const s = b[pt];
        if (!s) continue;
        const side = s === me ? 1 : -1;
        score += side * (100 + v.neighbors[pt].length * 3);
        let free = 0;
        const around = v.neighbors[pt];
        for (let i = 0; i < around.length; i++) if (b[around[i]] === 0) free++;
        if (free === 0) {
            if (side > 0) blockedMe++;
            else blockedFoe++;
        } else if (side > 0) mobilityMe += free;
    }
    let millsMe = 0;
    let millsFoe = 0;
    for (let k = 0; k < v.mills.length; k++) {
        const m = v.mills[k];
        const s = b[m[0]];
        if (s && b[m[1]] === s && b[m[2]] === s) {
            if (s === me) millsMe++;
            else millsFoe++;
        }
    }
    score += 30 * (millsMe - millsFoe);
    const [sureMe, looseMe] = threats(b, h, me, v);
    const [sureFoe, looseFoe] = threats(b, h, foe, v);
    score += 18 * (sureMe - sureFoe) + 5 * (looseMe - looseFoe);
    if (moving) {
        if (!v.flying || countOf(b, me) > 3) {
            if (mobilityMe === 0) return isFull(b, v) ? 0 : -WIN + ply; // 動かせる駒がない（負け。盤が全部埋まったら引き分け）
            if (countOf(b, foe) > 3 && blockedFoe === countOf(b, foe)) score += 300; // 相手が全部動けない（動かしたあとの相手の番で負けにできる）
        }
        score += 14 * (blockedFoe - blockedMe);
    } else {
        score += 6 * (blockedFoe - blockedMe);
    }
    return score;
}

const ABORT = Symbol('abort');

const isFull = (b, v) => v.points.every(pt => b[pt] !== 0);

class Searcher {
    constructor(limit, v = NINE) {
        this.v = v;
        this.nodes = 0;
        this.limit = limit;
        this.b = new Int8Array(24);
        this.h = new Int8Array(3);
        this.buf = Array.from({ length: 40 }, () => new Int32Array(1024));
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // color の番の局面を depth 手読む（終わっていない局面）
    nega(depth, color, alpha, beta, ply) {
        this.tick();
        const { b, h } = this;
        if (depth === 0) return evaluate(b, h, color, ply, this.v);
        const out = this.buf[ply];
        const n = generate(b, h, color, out, this.v);
        if (n === 0) return isFull(b, this.v) ? 0 : -WIN + ply; // 動かせる手がない（負け。盤が全部埋まったら引き分け）
        const foe = 3 - color;
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const code = out[i];
            apply(b, h, color, code);
            const v = (countOf(b, foe) + h[foe] <= 2) ? WIN - ply : -this.nega(depth - 1, foe, -beta, -alpha, ply + 1);
            undo(b, h, color, code);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * position：{ board（長さ24。0 なし・1 白・2 黒）, hand（[白の手持ち, 黒の手持ち]）, color（手番の色）, pending（ミルができて、取る駒を選ぶ途中か）, men（9 以外のときだけ）}
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit }
 * 戻り値：{ scored: [{ code, score }], depth, nodes }（pending のときの code は、取る点を rem に入れた置く手の形ではなく、取る点そのもの）
 */
export function analyze(position, opt) {
    const v = morrisOf(position.men);
    const s = new Searcher(Infinity, v);
    const { b, h } = s;
    position.board.forEach((v, i) => { b[i] = v; });
    h[1] = position.hand[0];
    h[2] = position.hand[1];
    const color = position.color;
    const foe = 3 - color;
    const roots = [];
    if (position.pending) {
        removables(b, foe, v).forEach(pt => roots.push(pt));
    } else {
        const out = s.buf[0];
        const n = generate(b, h, color, out, v);
        for (let i = 0; i < n; i++) roots.push(out[i]);
    }
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };

    // 手を打ったあとの点（相手の番から見た点を反転する）
    const after = (code, depth) => {
        if (position.pending) b[code] = 0;
        else apply(b, h, color, code);
        const v = (countOf(b, foe) + h[foe] <= 2) ? WIN : -s.nega(depth - 1, foe, -Infinity, Infinity, 1);
        if (position.pending) b[code] = foe;
        else undo(b, h, color, code);
        return v;
    };

    let scored = roots.map(code => ({ code, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        s.nodes = d > opt.depth ? s.nodes : 0;
        const order = [...scored].sort((x, y) => y.score - x.score);
        try {
            // 根は、すべての手を同じ窓で読む（雑音を足して選ぶので、同点の差も要る）
            scored = order.map(({ code }) => ({ code, score: after(code, d) }));
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            // 途中の読みは捨てる（盤は読む前の形に戻して、前の深さの答えを使う）
            position.board.forEach((v, i) => { b[i] = v; });
            h[1] = position.hand[0];
            h[2] = position.hand[1];
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, nodes: s.nodes };
}

export { decode, countOf, closes };
