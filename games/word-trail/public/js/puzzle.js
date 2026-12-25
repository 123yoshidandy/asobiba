/**
 * 盤づくりと、盤にある言葉をすべて探す（DOM にも時刻にも触れない）
 * 言葉を先にいくつか埋めてから、残りのマスを字の出やすさに合わせて埋める。言葉が目標の数に届くまで作り直す（回数の上限つき）
 */

import { createRandom, shuffle } from './random.js';
import { WORDS } from './words.js';
import { normalizeWord } from './kana.js';

export const MIN_LENGTH = 3;
export const SIZES = { small: 4, normal: 5 };
export const TARGETS = { small: 45, normal: 90 };
const ATTEMPTS = 24;

let dictionary = null;
// 清音にそろえた読み → 元の言葉（2つまで）、と、その途中までの集まり
export function getDictionary() {
    if (dictionary) return dictionary;
    const words = new Map();
    const prefixes = new Set();
    const letters = [];
    for (const word of WORDS) {
        const key = normalizeWord(word);
        if (key.length < MIN_LENGTH) continue;
        const same = words.get(key);
        if (same) {
            if (same.length < 2 && !same.includes(word)) same.push(word);
            continue;
        }
        words.set(key, [word]);
        for (let i = 1; i <= key.length; i++) prefixes.add(key.slice(0, i));
        letters.push(...key);
    }
    dictionary = { words, prefixes, letters, plantable: [...words.keys()].filter(k => k.length >= 3 && k.length <= 5) };
    return dictionary;
}

const tables = new Map();
export function neighbors(n) {
    if (tables.has(n)) return tables.get(n);
    const list = Array.from({ length: n * n }, (_, i) => {
        const x = i % n;
        const y = Math.floor(i / n);
        const out = [];
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                const ny = y + dy;
                if ((dx || dy) && nx >= 0 && ny >= 0 && nx < n && ny < n) out.push(ny * n + nx);
            }
        }
        return out;
    });
    tables.set(n, list);
    return list;
}

// 盤にある言葉すべて。{ 読み: 道 }
export function solve(cells, n) {
    const { words, prefixes } = getDictionary();
    const next = neighbors(n);
    const found = {};
    const used = new Array(cells.length).fill(false);
    const path = [];
    const walk = (cell, text) => {
        const key = text + cells[cell];
        if (!prefixes.has(key)) return;
        used[cell] = true;
        path.push(cell);
        if (words.has(key) && !found[key]) found[key] = [...path];
        for (const to of next[cell]) if (!used[to]) walk(to, key);
        used[cell] = false;
        path.pop();
    };
    for (let i = 0; i < cells.length; i++) walk(i, '');
    return found;
}

// word を、空きか同じ字のマスをつないで置けたら置く
function plant(cells, n, word, random) {
    const next = neighbors(n);
    const used = new Set();
    let budget = 60;
    const walk = (cell, i) => {
        if (budget-- <= 0 || used.has(cell) || (cells[cell] && cells[cell] !== word[i])) return false;
        used.add(cell);
        const before = cells[cell];
        cells[cell] = word[i];
        if (i === word.length - 1 || shuffle([...next[cell]], random).some(to => walk(to, i + 1))) return true;
        cells[cell] = before;
        used.delete(cell);
        return false;
    };
    return shuffle(cells.map((_, i) => i), random).some(start => walk(start, 0));
}

const cache = new Map();

// { n, cells, answers: { 読み: 道 } }。同じ seed と大きさなら同じ盤
export function makePuzzle(seed, size) {
    const id = `${seed}:${size}`;
    if (cache.has(id)) return cache.get(id);
    const n = SIZES[size];
    const { plantable, letters } = getDictionary();
    const random = createRandom(seed >>> 0);
    const pick = (list) => list[Math.floor(random() * list.length)];
    let best = null;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const cells = new Array(n * n).fill('');
        for (let i = 0; i < n * 3; i++) plant(cells, n, pick(plantable), random);
        for (let i = 0; i < cells.length; i++) cells[i] ||= pick(letters);
        const answers = solve(cells, n);
        const count = Object.keys(answers).length;
        if (!best || count > best.count) best = { n, cells, answers, count };
        if (count >= TARGETS[size]) break;
    }
    const puzzle = { n: best.n, cells: best.cells, answers: best.answers };
    if (cache.size >= 8) cache.delete(cache.keys().next().value);
    cache.set(id, puzzle);
    return puzzle;
}
