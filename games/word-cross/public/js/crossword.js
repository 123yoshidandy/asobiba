/**
 * クロスワードの盤を種から作る（DOM に触れない）
 * 言葉は1つのかたまりにつながり、隣り合う文字の並びはすべて置いた言葉になる
 * （交わるマスのほかでは、言葉の横や前後に文字を置かない）。打ち切りは、調べた置き方の数で決める
 */

import { createRandom, shuffle } from './random.js';
import { WORDS } from './words.js';

export const CROSS_LEVELS = {
    easy: { size: 6, target: 6, min: 4 },
    normal: { size: 8, target: 10, min: 7 },
    hard: { size: 10, target: 14, min: 10 }
};

const NODE_LIMIT = 250000;  // 全体で調べる置き方の数
const STEP = { a: [0, 1], d: [1, 0] };

const byChar = new Map();   // 文字 → [言葉の番号, その文字の位置]
WORDS.forEach(({ word }, w) => [...word].forEach((ch, i) => {
    if (!byChar.has(ch)) byChar.set(ch, []);
    byChar.get(ch).push([w, i]);
}));
const LETTERS = WORDS.map(({ word }) => [...word]);

// 置けるなら交わる数、置けないなら -1
function fit(grid, used, size, letters, row, col, dir) {
    const [dr, dc] = STEP[dir];
    const len = letters.length;
    const endRow = row + dr * (len - 1);
    const endCol = col + dc * (len - 1);
    if (row < 0 || col < 0 || endRow >= size || endCol >= size) return -1;
    const filled = (r, c) => r >= 0 && c >= 0 && r < size && c < size && grid[r * size + c] !== '';
    if (filled(row - dr, col - dc) || filled(endRow + dr, endCol + dc)) return -1;
    let cross = 0;
    for (let i = 0; i < len; i++) {
        const r = row + dr * i;
        const c = col + dc * i;
        const at = r * size + c;
        if (grid[at] !== '') {
            if (grid[at] !== letters[i] || used[at].includes(dir)) return -1;
            cross++;
        } else if (filled(r + dc, c + dr) || filled(r - dc, c - dr)) {
            return -1;
        }
    }
    return cross === len ? -1 : cross;
}

function put(grid, used, size, letters, row, col, dir) {
    const [dr, dc] = STEP[dir];
    letters.forEach((ch, i) => {
        const at = (row + dr * i) * size + col + dc * i;
        grid[at] = ch;
        used[at] += dir;
    });
}

function attempt({ size, target }, random, banned, budget) {
    const grid = Array(size * size).fill('');
    const used = Array(size * size).fill('');
    const placed = [];
    const taken = new Set(banned);
    const firsts = [];
    LETTERS.forEach((letters, w) => { if (!taken.has(w) && letters.length >= Math.min(5, size - 2) && letters.length <= size) firsts.push(w); });
    const first = firsts[Math.floor(random() * firsts.length)];
    const row = Math.floor(random() * size);
    const col = Math.floor(random() * (size - LETTERS[first].length + 1));
    put(grid, used, size, LETTERS[first], row, col, 'a');
    placed.push({ w: first, row, col, dir: 'a' });
    taken.add(first);

    while (placed.length < target && budget.left > 0) {
        let best = null;
        const cells = shuffle(grid.map((ch, at) => (ch !== '' && used[at].length === 1 ? at : -1)).filter((at) => at >= 0), random);
        for (const at of cells) {
            const dir = used[at] === 'a' ? 'd' : 'a';
            const [dr, dc] = STEP[dir];
            for (const [w, i] of byChar.get(grid[at])) {
                if (taken.has(w) || LETTERS[w].length > size) continue;
                budget.left--;
                const r = Math.floor(at / size) - dr * i;
                const c = (at % size) - dc * i;
                const cross = fit(grid, used, size, LETTERS[w], r, c, dir);
                if (cross < 1) continue;
                // 交わりが多いほどよい。あとは偶然で選ぶ（短めの言葉を少し優先して、数を増やす）
                const score = cross * 10 - LETTERS[w].length + random() * 6;
                if (!best || score > best.score) best = { w, row: r, col: c, dir, score };
            }
            if (budget.left <= 0) break;
        }
        if (!best) break;
        put(grid, used, size, LETTERS[best.w], best.row, best.col, best.dir);
        placed.push(best);
        taken.add(best.w);
    }
    return placed;
}

// 盤の中央に寄せて、番号を付ける
function finish(size, placed, seed) {
    const ends = placed.map((p) => ({
        row: p.row + STEP[p.dir][0] * (LETTERS[p.w].length - 1),
        col: p.col + STEP[p.dir][1] * (LETTERS[p.w].length - 1)
    }));
    const top = Math.min(...placed.map((p) => p.row));
    const left = Math.min(...placed.map((p) => p.col));
    const shiftRow = Math.floor((size - (Math.max(...ends.map((e) => e.row)) - top + 1)) / 2) - top;
    const shiftCol = Math.floor((size - (Math.max(...ends.map((e) => e.col)) - left + 1)) / 2) - left;
    const cells = Array(size * size).fill('');
    const used = Array(size * size).fill('');
    const words = placed.map((p) => {
        const row = p.row + shiftRow;
        const col = p.col + shiftCol;
        put(cells, used, size, LETTERS[p.w], row, col, p.dir);
        return { word: WORDS[p.w].word, clue: WORDS[p.w].clue, row, col, dir: p.dir };
    });
    words.sort((a, b) => a.row - b.row || a.col - b.col || a.dir.localeCompare(b.dir));
    let num = 0;
    let last = -1;
    for (const word of words) {
        const at = word.row * size + word.col;
        if (at !== last) num++;
        last = at;
        word.num = num;
    }
    return { size, seed, cells, words };
}

export function makeCrossword(level, seed, avoid = []) {
    const spec = CROSS_LEVELS[level] ?? CROSS_LEVELS.normal;
    const random = createRandom(seed);
    const avoided = new Set(avoid);
    const banned = [];
    WORDS.forEach(({ word }, w) => { if (avoided.has(word)) banned.push(w); });
    const budget = { left: NODE_LIMIT };
    let best = [];
    // 目標の数に届くまで作り直す。打ち切ったら、いちばん多く置けたものを使う
    do {
        const placed = attempt(spec, random, banned, budget);
        if (placed.length > best.length) best = placed;
    } while (best.length < spec.target && budget.left > 0);
    return finish(spec.size, best, seed);
}

// 言葉が通るマスの番号
export function wordCells(size, word) {
    const [dr, dc] = STEP[word.dir];
    return [...word.word].map((_, i) => (word.row + dr * i) * size + word.col + dc * i);
}
