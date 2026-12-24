/**
 * 盤の形と、置き方の判定・点の計算（DOM にも進行にも依存しない。画面の下書き・CPU・サーバーで共通）
 */

import { TILE_POINTS } from './tiles.js';
import { isWord, textOf } from './dictionary.js';

export const SIZE = 9;
export const CENTER = 40;
export const RACK_SIZE = 7;
export const BINGO_BONUS = 30;

// 点の増えるマス。T：言葉3倍、D：言葉2倍、t：字3倍、d：字2倍
const LAYOUT = [
    'T..d.d..T',
    '.D..t..D.',
    '..D...D..',
    'd..D.D..d',
    '.t..D..t.',
    'd..D.D..d',
    '..D...D..',
    '.D..t..D.',
    'T..d.d..T'
].join('');
export const premiumAt = (at) => (LAYOUT[at] === '.' ? null : LAYOUT[at]);
const LETTER_TIMES = { t: 3, d: 2 };
const WORD_TIMES = { T: 3, D: 2 };

export const isEmptyBoard = (board) => board.every((cell) => !cell);

// at を含む、step（1：横、SIZE：縦）方向の字の並びのマス
function runThrough(cells, at, step) {
    const inLine = (i) => i >= 0 && i < SIZE * SIZE && (step === SIZE || Math.floor(i / SIZE) === Math.floor(at / SIZE));
    let start = at;
    while (inLine(start - step) && cells[start - step]) start -= step;
    const run = [];
    for (let i = start; inLine(i) && cells[i]; i += step) run.push(i);
    return run;
}

// tiles: [{ at, tile }]。置けるなら { words: [{ text, cells, points }], points }、置けないなら { error }
export function evaluate(board, rack, tiles) {
    if (!Array.isArray(tiles) || !tiles.length) return { error: '牌を置いてください' };
    const left = [...rack];
    const cells = [...board];
    for (const { at, tile } of tiles) {
        if (!Number.isInteger(at) || at < 0 || at >= SIZE * SIZE || cells[at]) return { error: 'そのマスには置けません' };
        const index = left.indexOf(tile);
        if (index < 0) return { error: '手元にない牌です' };
        left.splice(index, 1);
        cells[at] = tile;
    }
    const spots = tiles.map((t) => t.at).sort((a, b) => a - b);
    const row = Math.floor(spots[0] / SIZE);
    const sameRow = spots.every((at) => Math.floor(at / SIZE) === row);
    const sameColumn = spots.every((at) => at % SIZE === spots[0] % SIZE);
    if (!sameRow && !sameColumn) return { error: '縦か横の1列に置きます' };
    const step = sameRow ? 1 : SIZE;
    for (let at = spots[0]; at <= spots.at(-1); at += step) {
        if (!cells[at]) return { error: 'すき間を空けずに置きます' };
    }
    const first = isEmptyBoard(board);
    if (first) {
        if (!spots.includes(CENTER)) return { error: '最初は中央のマスを通します' };
        if (tiles.length < 2) return { error: '最初は2枚以上置きます' };
    }
    const fresh = new Set(spots);
    const runs = new Map();
    for (const at of spots) {
        for (const direction of [1, SIZE]) {
            const run = runThrough(cells, at, direction);
            if (run.length > 1) runs.set(`${direction}:${run[0]}`, run);
        }
    }
    const list = [...runs.values()];
    if (!first && !list.some((run) => run.some((at) => !fresh.has(at)))) return { error: '盤の牌につながるように置きます' };
    if (!list.length) return { error: '言葉になるように置きます' };
    const words = [];
    for (const run of list) {
        const key = run.map((at) => cells[at]).join('');
        if (!isWord(key)) return { error: `「${key}」は言葉の一覧にありません` };
        let sum = 0;
        let times = 1;
        for (const at of run) {
            const premium = fresh.has(at) ? premiumAt(at) : null;
            sum += TILE_POINTS[cells[at]] * (LETTER_TIMES[premium] ?? 1);
            times *= WORD_TIMES[premium] ?? 1;
        }
        words.push({ text: textOf(key), cells: run, points: sum * times });
    }
    const bonus = tiles.length === RACK_SIZE ? BINGO_BONUS : 0;
    return { words, bonus, points: words.reduce((total, word) => total + word.points, bonus) };
}
