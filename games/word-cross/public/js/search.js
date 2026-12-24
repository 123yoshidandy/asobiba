/**
 * 言葉探しの表を種から作る（DOM に触れない）
 */

import { createRandom, shuffle } from './random.js';
import { WORDS } from './words.js';

// dirs は [行の向き, 列の向き]。むずかしいは逆向き（左・上へ読む）もある
const FORWARD = [[0, 1], [1, 0], [1, 1]];
export const SEARCH_LEVELS = {
    easy: { size: 6, count: 5, dirs: FORWARD },
    normal: { size: 8, count: 8, dirs: [...FORWARD, [-1, 1]] },
    hard: { size: 10, count: 10, dirs: [...FORWARD, [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]] }
};

const reverse = (word) => [...word].reverse().join('');
const overlaps = (a, b) => a.includes(b) || b.includes(a) || a.includes(reverse(b)) || reverse(b).includes(a);

export function makeSearch(level, seed, avoid = []) {
    const spec = SEARCH_LEVELS[level] ?? SEARCH_LEVELS.normal;
    const { size, count, dirs } = spec;
    const random = createRandom(seed);
    const avoided = new Set(avoid);
    const pool = shuffle(WORDS.map(({ word }) => word).filter((w) => [...w].length <= size && !avoided.has(w)), random);
    const cells = Array(size * size).fill('');
    const words = [];

    for (const word of pool) {
        if (words.length >= count) break;
        if (words.some((w) => overlaps(w.word, word))) continue;
        const letters = [...word];
        const len = letters.length;
        for (let tries = 0; tries < 60; tries++) {
            const [dr, dc] = dirs[Math.floor(random() * dirs.length)];
            const row = Math.floor(random() * size);
            const col = Math.floor(random() * size);
            const endRow = row + dr * (len - 1);
            const endCol = col + dc * (len - 1);
            if (endRow < 0 || endCol < 0 || endRow >= size || endCol >= size) continue;
            const at = letters.map((_, i) => (row + dr * i) * size + col + dc * i);
            if (at.some((p, i) => cells[p] !== '' && cells[p] !== letters[i])) continue;
            if (at.every((p) => cells[p] !== '')) continue;
            at.forEach((p, i) => { cells[p] = letters[i]; });
            words.push({ word, from: [row, col], to: [endRow, endCol] });
            break;
        }
    }
    // 空いたマスは、言葉に使う文字の出やすさに合わせて埋める
    const letters = WORDS.flatMap(({ word }) => [...word]);
    for (let i = 0; i < cells.length; i++) {
        if (cells[i] === '') cells[i] = letters[Math.floor(random() * letters.length)];
    }
    return { size, seed, cells, words };
}

// 2つのマスを結ぶ、縦・横・斜めの直線のマス番号（直線でなければ null）
export function lineCells(size, from, to) {
    const valid = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0 && n < size);
    if (!valid(from) || !valid(to)) return null;
    const dr = to[0] - from[0];
    const dc = to[1] - from[1];
    const len = Math.max(Math.abs(dr), Math.abs(dc));
    if (!len || (dr && dc && Math.abs(dr) !== Math.abs(dc))) return null;
    return Array.from({ length: len + 1 }, (_, i) => (from[0] + Math.sign(dr) * i) * size + from[1] + Math.sign(dc) * i);
}
