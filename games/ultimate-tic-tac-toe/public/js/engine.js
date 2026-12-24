/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は小盤ごとの 9 ビットの印の集まり（x[b]・o[b]。ビット c が小盤 b の位置 c）。置く・戻すではなく、コピーに打って進める
 * 手の番号 sq = 小盤 * 9 + 位置（rules.js と同じ）。印は 1 朱・2 藍
 *
 * 2つの読み
 * - 静的な評価と2手読み（ふつう）：取った小盤・大盤の並び・小盤の並びの点で局面を評価し、自分の手と相手の返しの2手を読む。
 *   「相手を、すぐ小盤を取られる小盤へ送り込まない」「相手に好きな小盤を選ばせない」は、この2手読みで自然に出る
 * - モンテカルロ木探索（つよい）：手をランダムに最後まで打つ試合（プレイアウト）を、決めた回数だけ繰り返し、勝ちの多い手を選ぶ。
 *   時間ではなく回数で打ち切る（端末の速さで手が変わらないように。テストで再現できるように）
 */

import { LINES, CENTER_BOARD } from './rules.js';

export const WIN = 100000;

// 9 ビットの印に、三目がある（0〜511 → 0/1）
const WIN9 = new Uint8Array(512);
for (let mask = 0; mask < 512; mask++) {
    WIN9[mask] = LINES.some(line => line.every(c => mask & (1 << c))) ? 1 : 0;
}

// ---- 局面 ----

export function newState() {
    return { x: new Int16Array(9), o: new Int16Array(9), own: new Int8Array(9), bx: 0, bo: 0, bd: 0, turn: 1, next: -1, over: 0, open: false, heavy: false };
}

export function copyState(dst, src) {
    dst.x.set(src.x);
    dst.o.set(src.o);
    dst.own.set(src.own);
    dst.bx = src.bx;
    dst.bo = src.bo;
    dst.bd = src.bd;
    dst.turn = src.turn;
    dst.next = src.next;
    dst.over = src.over;
    dst.open = src.open;
    dst.heavy = src.heavy;
    return dst;
}

// 全部の小盤が決まって三目がないときの結果（3 は引き分け。'heavy' は数の多いほう）
function fullResult(s) {
    if (!s.heavy) return 3;
    const center = 1 << CENTER_BOARD;
    const x = bitCount(s.bx) + (s.bx & center ? 1 : 0);
    const o = bitCount(s.bo) + (s.bo & center ? 1 : 0);
    return x === o ? 3 : x > o ? 1 : 2;
}

// cells（81個の印）・次に打つ印・送り先（-1：どこでも）から局面を作る
// rule：決まり。owners：'open' では両方の三目がある小盤があるので、持ち主を渡す
export function fromCells(cells, turn, forced, rule = 'normal', owners = null) {
    const s = newState();
    s.open = rule === 'open';
    s.heavy = rule === 'heavy';
    for (let b = 0; b < 9; b++) {
        for (let c = 0; c < 9; c++) {
            const m = cells[b * 9 + c];
            if (m === 1) s.x[b] |= 1 << c;
            else if (m === 2) s.o[b] |= 1 << c;
        }
        const known = owners?.[b];
        if (known === 1 || (known === undefined && WIN9[s.x[b]])) {
            s.own[b] = 1;
            s.bx |= 1 << b;
            s.bd |= 1 << b;
        } else if (known === 2 || (known === undefined && WIN9[s.o[b]])) {
            s.own[b] = 2;
            s.bo |= 1 << b;
            s.bd |= 1 << b;
        } else if ((s.x[b] | s.o[b]) === 511) {
            s.own[b] = 3;
            s.bd |= 1 << b;
        }
    }
    s.turn = turn;
    s.next = forced >= 0 && !(s.bd & (1 << forced)) ? forced : -1;
    if (WIN9[s.bx]) s.over = 1;
    else if (WIN9[s.bo]) s.over = 2;
    else if (s.bd === 511) s.over = fullResult(s);
    return s;
}

// 手 move を打つ。打ったあとの over（0 続く／1 朱の勝ち／2 藍の勝ち／3 引き分け）を返す
export function play(s, move) {
    const b = (move / 9) | 0;
    const c = move - b * 9;
    const bit = 1 << c;
    const undecided = !(s.bd & (1 << b));
    if (s.turn === 1) {
        s.x[b] |= bit;
        if (undecided && WIN9[s.x[b]]) {
            s.own[b] = 1;
            s.bx |= 1 << b;
            s.bd |= 1 << b;
            if (WIN9[s.bx]) s.over = 1;
        }
    } else {
        s.o[b] |= bit;
        if (undecided && WIN9[s.o[b]]) {
            s.own[b] = 2;
            s.bo |= 1 << b;
            s.bd |= 1 << b;
            if (WIN9[s.bo]) s.over = 2;
        }
    }
    if (!(s.bd & (1 << b)) && (s.x[b] | s.o[b]) === 511) {
        s.own[b] = 3;
        s.bd |= 1 << b;
    }
    if (!s.over && s.bd === 511) s.over = fullResult(s);
    s.next = s.bd & (1 << c) ? -1 : c;
    s.turn = 3 - s.turn;
    return s.over;
}

// 打てる手を buf に入れて、数を返す
export function genMoves(s, buf) {
    let n = 0;
    const from = s.next >= 0 ? s.next : 0;
    const to = s.next >= 0 ? s.next : 8;
    for (let b = from; b <= to; b++) {
        if (!s.open && s.bd & (1 << b)) continue;
        let free = ~(s.x[b] | s.o[b]) & 511;
        while (free) {
            const low = free & -free;
            buf[n++] = b * 9 + 31 - Math.clz32(low);
            free ^= low;
        }
    }
    return n;
}

// ---- 静的な評価（ふつう） ----

const BOARD_WEIGHT = [1.2, 1, 1.2, 1, 1.6, 1, 1.2, 1, 1.2];   // 角と真ん中の小盤は、並びの数が多い
const SMALL_LINE = [0, 1, 5];                                     // 小盤の中で、印が自分だけの並びの点（0・1・2つ）
const BIG_LINE = [0, 10, 60];                                     // 大盤で、取った小盤が自分だけの並びの点（0・1・2つ）

// 朱から見た評価（大きいほど朱が有利）
export function evaluateX(s) {
    if (s.over === 1) return WIN;
    if (s.over === 2) return -WIN;
    if (s.over === 3) return 0;
    let score = 0;
    // 真ん中は2枚分
    if (s.heavy) score += s.own[CENTER_BOARD] === 1 ? 30 : s.own[CENTER_BOARD] === 2 ? -30 : 0;
    for (let b = 0; b < 9; b++) {
        const w = BOARD_WEIGHT[b];
        if (s.own[b] === 1) score += 30 * w;
        else if (s.own[b] === 2) score -= 30 * w;
        else if (s.own[b] === 0) {
            const x = s.x[b];
            const o = s.o[b];
            for (const line of LINES) {
                const mask = (1 << line[0]) | (1 << line[1]) | (1 << line[2]);
                const mx = x & mask;
                const mo = o & mask;
                if (mx && mo) continue;
                if (mx) score += SMALL_LINE[bitCount(mx)] * w;
                else if (mo) score -= SMALL_LINE[bitCount(mo)] * w;
            }
            if (x & 16) score += 1.5 * w;
            else if (o & 16) score -= 1.5 * w;
        }
    }
    for (const line of LINES) {
        const mask = (1 << line[0]) | (1 << line[1]) | (1 << line[2]);
        if (s.bd & mask & ~(s.bx | s.bo)) continue;   // 引き分けの小盤が入った並びは使えない
        const mx = s.bx & mask;
        const mo = s.bo & mask;
        if (mx && mo) continue;
        if (mx) score += BIG_LINE[bitCount(mx)];
        else if (mo) score -= BIG_LINE[bitCount(mo)];
    }
    // 送り先が決まっていると、手番の人は好きな小盤を選べる
    if (s.next < 0) score += s.turn === 1 ? 6 : -6;
    return score;
}

const bitCount = (v) => (v & 1) + ((v >> 1) & 1) + ((v >> 2) & 1) + ((v >> 3) & 1) + ((v >> 4) & 1) + ((v >> 5) & 1) + ((v >> 6) & 1) + ((v >> 7) & 1) + ((v >> 8) & 1);

// 今の手番の人から見た評価
const evaluateFor = (s, mark) => (mark === 1 ? evaluateX(s) : -evaluateX(s));

const scratch = [newState(), newState()];
const movesBuf = [new Int8Array(81), new Int8Array(81)];

// 手番の人の手を、2手読み（自分の手と相手の返し）で評価する。[{ sq, score }]（score：手番の人から見た、相手の返しまで読んだ評価）
export function scoreMoves(root, depth = 2) {
    const me = root.turn;
    const buf = movesBuf[0];
    const n = genMoves(root, buf);
    const list = [];
    const mine = scratch[0];
    for (let i = 0; i < n; i++) {
        const sq = buf[i];
        copyState(mine, root);
        play(mine, sq);
        let score;
        if (mine.over) score = evaluateFor(mine, me) + (mine.over === me ? 50 : 0);
        else if (depth <= 1) score = evaluateFor(mine, me);
        else {
            // 相手の返し：相手にとって一番よい手（自分にとって一番悪い）
            const reply = scratch[1];
            const rbuf = movesBuf[1];
            const m = genMoves(mine, rbuf);
            score = Infinity;
            for (let j = 0; j < m; j++) {
                copyState(reply, mine);
                play(reply, rbuf[j]);
                const v = evaluateFor(reply, me);
                if (v < score) score = v;
            }
        }
        list.push({ sq, score });
    }
    return list;
}

// ---- モンテカルロ木探索（つよい） ----

function playout(s, rand, buf) {
    while (!s.over) {
        const n = genMoves(s, buf);
        play(s, buf[(rand() * n) | 0]);
    }
    return s.over;
}

// 手番の人の局面 root を、iterations 回のプレイアウトで読む。{ scored: [{ sq, score（勝率）, visits }], nodes }
export function mcts(root, iterations, rand, { explore = 1.1 } = {}) {
    const buf = new Int8Array(81);
    const s = newState();
    const top = { move: -1, parent: null, kids: [], untried: [], n: 0, w: 0, mover: 3 - root.turn };
    {
        const n = genMoves(root, buf);
        top.untried = Array.from(buf.subarray(0, n));
    }
    // 一手で勝てる手があれば、それを返す（読むまでもない）
    for (const sq of top.untried) {
        copyState(s, root);
        if (play(s, sq) === root.turn) return { scored: [{ sq, score: 1, visits: 1 }], nodes: 1 };
    }
    let nodes = 1;
    for (let it = 0; it < iterations; it++) {
        copyState(s, root);
        let node = top;
        // 1 選ぶ：まだ試していない手がない節点は、UCB の高い子へ進む
        while (!s.over && node.untried.length === 0 && node.kids.length) {
            const logN = Math.log(node.n);
            let best = null;
            let bestValue = -Infinity;
            for (const kid of node.kids) {
                const value = kid.w / kid.n + explore * Math.sqrt(logN / kid.n);
                if (value > bestValue) {
                    bestValue = value;
                    best = kid;
                }
            }
            node = best;
            play(s, node.move);
        }
        // 2 広げる：試していない手を1つ打つ
        if (!s.over && node.untried.length) {
            const i = (rand() * node.untried.length) | 0;
            const move = node.untried[i];
            node.untried[i] = node.untried[node.untried.length - 1];
            node.untried.pop();
            const mover = s.turn;
            play(s, move);
            const kid = { move, parent: node, kids: [], untried: [], n: 0, w: 0, mover };
            if (!s.over) {
                const n = genMoves(s, buf);
                kid.untried = Array.from(buf.subarray(0, n));
            }
            node.kids.push(kid);
            node = kid;
            nodes++;
        }
        // 3 最後まで打つ → 4 結果を戻す
        const result = playout(s, rand, buf);
        for (let at = node; at; at = at.parent) {
            at.n++;
            if (result === 3) at.w += 0.5;
            else if (result === at.mover) at.w += 1;
        }
    }
    const scored = top.kids.map(k => ({ sq: k.move, score: k.w / k.n, visits: k.n }));
    scored.sort((a, b) => b.visits - a.visits || b.score - a.score || a.sq - b.sq);
    return { scored, nodes };
}
