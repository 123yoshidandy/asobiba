/**
 * 対戦の CPU（DOM に触れない）。置き場所（列と向き）を読んで決める。打ち切りは、調べた盤の数（nodes）
 *
 *   easy    目先だけを見て、半分はでたらめに置く
 *   normal  今の組だけを読む。消せればすぐ消し、同じ色を寄せる
 *   strong  次の組まで読み、色を足したときに続く連鎖（仕込み）を大きくする。小さい連鎖は温存する
 */

import {
    COLS, COLORS, GARBAGE, ROWS, SPAWN_X, SPAWN_Y, VISIBLE, OFFSETS, index, pairAt, resolve
} from './game.js';
import { createRandom, hashSeed } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();

export const NODE_LIMIT = { easy: 40, normal: 80, strong: 2600 };

const heightsOf = (board) => Array.from({ length: COLS }, (_, x) => {
    let y = 0;
    while (y < ROWS && board[index(x, y)]) y++;
    return y;
});

// 置ける所（出た位置から横へ動かして届くもの）
export function placements(board) {
    const h = heightsOf(board);
    const reach = (from, to) => {
        const d = Math.sign(to - from);
        for (let x = from; x !== to + d && d; x += d) if (h[x] > SPAWN_Y) return false;
        return true;
    };
    const out = [];
    for (let rot = 0; rot < 4; rot++) {
        for (let x = 0; x < COLS; x++) {
            const cx = x + OFFSETS[rot][0];
            if (cx < 0 || cx >= COLS || !reach(SPAWN_X, x) || !reach(SPAWN_X, cx)) continue;
            out.push({ x, rot });
        }
    }
    return out;
}

function put(board, x, color) {
    let y = 0;
    while (y < ROWS && board[index(x, y)]) y++;
    if (y < ROWS) board[index(x, y)] = color;
}

// その置き方をしたあとの盤と、起きる連鎖
export function place(board, pair, { x, rot }) {
    const next = board.slice();
    const [dx] = OFFSETS[rot];
    const cx = x + dx;
    if (rot === 2) { put(next, cx, pair.b); put(next, x, pair.a); } else { put(next, x, pair.a); put(next, cx, pair.b); }
    const result = resolve(next);
    return { board: next, ...result, dead: next[index(SPAWN_X, SPAWN_Y)] !== 0 };
}

// 盤の形のよさ：同じ色の寄り・高さ・出口のまわりの空き
export function shape(board) {
    const h = heightsOf(board);
    let value = 0;
    for (let c = 0; c < COLS * VISIBLE; c++) {
        const color = board[c];
        if (!color || color === GARBAGE) continue;
        if (c % COLS < COLS - 1 && board[c + 1] === color) value += 3;
        if (board[c + COLS] === color) value += 3;
    }
    for (let x = 0; x < COLS; x++) value -= h[x] * h[x] * 0.12;
    value -= Math.max(0, h[SPAWN_X] - 6) * 14 + Math.max(0, h[SPAWN_X + 1] - 8) * 6;
    return value;
}

// 仕込み：どこかの列に 1 個足したときに起きる、いちばん長い連鎖
function potential(board, budget) {
    let best = 0;
    let score = 0;
    const h = heightsOf(board);
    for (let x = 0; x < COLS; x++) {
        if (h[x] >= VISIBLE) continue;
        for (let color = 1; color <= COLORS; color++) {
            if (budget.nodes <= 0) return { chain: best, score };
            // となりに同じ色がなければ、足しても何も消えない
            const y = h[x];
            const touches = (y > 0 && board[index(x, y - 1)] === color) || (x > 0 && board[index(x - 1, y)] === color)
                || (x < COLS - 1 && board[index(x + 1, y)] === color);
            if (!touches) continue;
            budget.nodes--;
            const test = board.slice();
            test[index(x, y)] = color;
            const r = resolve(test);
            if (r.chain > best || (r.chain === best && r.score > score)) { best = r.chain; score = r.score; }
        }
    }
    return { chain: best, score };
}

function strongChoice(player, seed, options, budget) {
    const { board, cur } = player;
    const height = Math.max(...heightsOf(board));
    const hurry = height >= 9 || player.pending >= 4;
    const next = pairAt(seed, player.n);
    const judged = options.map(move => {
        budget.nodes--;
        const r = place(board, cur, move);
        let value = shape(r.board);
        if (r.dead) value -= 1e7;
        if (r.chain) {
            // 大きい連鎖は打つ。小さいのは、急ぐときのほかは温存する
            if (r.chain >= 3 || hurry) value += 600 + r.score * 0.6;
            else value -= 60 + r.popped * 12;
        }
        return { move, r, value };
    }).sort((a, b) => b.value - a.value);

    let best = null;
    for (const item of judged.slice(0, 12)) {
        let value = item.value;
        if (!item.r.dead) {
            const p = potential(item.r.board, budget);
            value += p.chain * p.chain * (hurry ? 8 : 32) + Math.min(p.score, 6000) * 0.02;
            if (budget.nodes > 0) {
                let follow = -Infinity;
                for (const move of placements(item.r.board)) {
                    if (budget.nodes-- <= 0) break;
                    const r2 = place(item.r.board, next, move);
                    if (r2.dead) continue;
                    let v = shape(r2.board) - shape(item.r.board);
                    if (r2.chain >= 3 || (hurry && r2.chain)) v += 300 + r2.score * 0.3;
                    else if (r2.chain) v -= 40;
                    follow = Math.max(follow, v);
                }
                if (follow > -Infinity) value += follow * 0.5;
            }
        }
        if (!best || value > best.value) best = { move: item.move, value };
    }
    return best.move;
}

/** 今の組の置き場所を決める。同じ局面なら同じ答え */
export function choosePlacement(match, p, level) {
    const player = match.players[p];
    const lv = normalizeLevel(level);
    const options = placements(player.board);
    if (!player.cur || !options.length) return null;
    const budget = { nodes: NODE_LIMIT[lv] };
    const random = createRandom(hashSeed(`${match.seed}:cpu:${p}:${player.n}`));
    if (lv === 'strong') return strongChoice(player, match.seed, options, budget);
    if (lv === 'easy' && random() < 0.5) {
        const alive = options.filter(move => !place(player.board, player.cur, move).dead);
        const list = alive.length ? alive : options;
        return list[Math.floor(random() * list.length)];
    }
    let best = null;
    for (const move of options) {
        if (budget.nodes-- <= 0) break;
        const r = place(player.board, player.cur, move);
        const value = (r.dead ? -1e7 : 0) + shape(r.board) + (lv === 'normal' ? r.popped * 10 + r.score * 0.1 : r.popped * 3)
            + random() * (lv === 'easy' ? 30 : 4);
        if (!best || value > best.value) best = { move, value };
    }
    return best.move;
}
