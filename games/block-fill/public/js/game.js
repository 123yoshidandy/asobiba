/**
 * ブロック詰めのルール（DOM に触れない）
 *
 * 8×8 の盤に、3つずつ届く形を置く。たて・よこの列が埋まると消える。3つ置き切ると次の3つが届き、残りの形がどこにも置けなくなったら終わり
 * 届く形はシードと何組目かで決まる。3つを順に置き切る手順がある組だけを出す
 * game は数と配列だけでできていて、そのまま JSON にして途中の保存にできる
 */

import { createRandom, hashSeed } from './random.js';

export const SIZE = 8;
export const DIFFICULTIES = [
    { id: 'easy', label: 'やさしい', note: '小さい形が多め' },
    { id: 'normal', label: 'ふつう', note: 'いろいろな形' },
    { id: 'hard', label: 'むずかしい', note: '大きい形が多め' }
];
export const normalizeDifficulty = (id) => (DIFFICULTIES.some(d => d.id === id) ? id : 'normal');

const DEAL_TRIES = 30;      // 置き切れる組が出るまで引き直す回数
const SEARCH_NODES = 3000;  // 置き切れるかを調べる、置いてみる数の上限

const cellsOf = (rows) => rows.flatMap((row, r) => [...row].flatMap((ch, c) => (ch === '#' ? [[r, c]] : [])));
const turn = (cells) => {
    const next = cells.map(([r, c]) => [c, -r]);
    const top = Math.min(...next.map(p => p[0]));
    const left = Math.min(...next.map(p => p[1]));
    return next.map(([r, c]) => [r - top, c - left]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
};

// 形の仲間ごとの出やすさ [やさしい, ふつう, むずかしい]。仲間の中の向きは、同じ割合で出る
const FAMILIES = [
    { rows: ['#'], weight: [8, 3, 2] },
    { rows: ['##'], weight: [12, 6, 3] },
    { rows: ['###'], weight: [12, 8, 6] },
    { rows: ['####'], weight: [6, 7, 7] },
    { rows: ['#####'], weight: [2, 4, 7] },
    { rows: ['##', '##'], weight: [10, 8, 7] },
    { rows: ['###', '###', '###'], weight: [1, 3, 6] },
    { rows: ['###', '###'], weight: [3, 4, 6] },
    { rows: ['#.', '##'], weight: [12, 8, 6] },
    { rows: ['#..', '###'], weight: [4, 7, 8] },
    { rows: ['..#', '###'], weight: [4, 7, 8] },
    { rows: ['###', '.#.'], weight: [4, 6, 7] },
    { rows: ['##.', '.##'], weight: [3, 5, 7] },
    { rows: ['.##', '##.'], weight: [3, 5, 7] },
    { rows: ['#..', '#..', '###'], weight: [1, 3, 6] }
];

// SHAPES[id] = { cells, family, height, width }。id は保存に入るので、並びは変えない
export const SHAPES = [];
FAMILIES.forEach((family, index) => {
    const seen = new Set();
    const variants = [];
    let cells = cellsOf(family.rows);
    for (let i = 0; i < 4; i++) {
        const key = JSON.stringify(cells);
        if (!seen.has(key)) {
            seen.add(key);
            variants.push(cells);
        }
        cells = turn(cells);
    }
    for (const shape of variants) {
        SHAPES.push({
            cells: shape,
            family: index,
            share: variants.length,
            height: Math.max(...shape.map(p => p[0])) + 1,
            width: Math.max(...shape.map(p => p[1])) + 1
        });
    }
});

export const emptyBoard = () => new Array(SIZE * SIZE).fill(0);

export function canPlace(board, id, row, col) {
    const shape = SHAPES[id];
    if (!shape || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row + shape.height > SIZE || col + shape.width > SIZE) return false;
    return shape.cells.every(([r, c]) => !board[(row + r) * SIZE + col + c]);
}

export function positions(board, id) {
    const found = [];
    for (let row = 0; row < SIZE; row++) {
        for (let col = 0; col < SIZE; col++) {
            if (canPlace(board, id, row, col)) found.push([row, col]);
        }
    }
    return found;
}
export const fits = (board, id) => positions(board, id).length > 0;

// 置いて、埋まった列を消した盤と、消えた列
export function placeOn(board, id, row, col) {
    const next = board.slice();
    for (const [r, c] of SHAPES[id].cells) next[(row + r) * SIZE + col + c] = SHAPES[id].family + 1;
    const line = [...Array(SIZE).keys()];
    const rows = line.filter(r => line.every(c => next[r * SIZE + c]));
    const cols = line.filter(c => line.every(r => next[r * SIZE + c]));
    for (const r of rows) for (const c of line) next[r * SIZE + c] = 0;
    for (const c of cols) for (const r of line) next[r * SIZE + c] = 0;
    return { board: next, rows, cols };
}

// ids を、順番を自由に選んで全部置けるか。打ち切ったら false
export function playable(board, ids, budget = { nodes: SEARCH_NODES }) {
    if (!ids.length) return true;
    const tried = new Set();
    for (let i = 0; i < ids.length; i++) {
        if (tried.has(ids[i])) continue;
        tried.add(ids[i]);
        const rest = ids.filter((_, k) => k !== i);
        for (const [row, col] of positions(board, ids[i])) {
            if (budget.nodes-- <= 0) return false;
            if (playable(placeOn(board, ids[i], row, col).board, rest, budget)) return true;
        }
    }
    return false;
}

function pickShape(random, level) {
    const total = SHAPES.reduce((sum, s) => sum + FAMILIES[s.family].weight[level] / s.share, 0);
    let value = random() * total;
    for (let id = 0; id < SHAPES.length; id++) {
        value -= FAMILIES[SHAPES[id].family].weight[level] / SHAPES[id].share;
        if (value < 0) return id;
    }
    return 0;
}

// deal 組目の3つ（置き切れる組）
export function dealFor(seed, deal, board, difficulty) {
    const level = DIFFICULTIES.findIndex(d => d.id === normalizeDifficulty(difficulty));
    const random = createRandom(hashSeed(`${seed}:${deal}`));
    for (let i = 0; i < DEAL_TRIES; i++) {
        const tray = [pickShape(random, level), pickShape(random, level), pickShape(random, level)];
        if (playable(board, tray)) return tray;
    }
    // 1マス3つは、空きが1つでもあれば必ず置き切れる（空きが1つなら、置くと列が消える）
    return [0, 0, 0];
}

export function createGame(seed, difficulty = 'normal') {
    const level = normalizeDifficulty(difficulty);
    const board = emptyBoard();
    return { v: 1, seed, difficulty: level, board, deal: 0, tray: dealFor(seed, 0, board, level), score: 0, combo: 0, lines: 0, placed: 0, phase: 'play', log: [] };
}

// 列を消したときの点（n 本を同時に・combo 回続けて）
export const clearPoints = (n, combo) => (n ? 10 * n * n + 10 * (combo - 1) : 0);

// { type: 'place', slot, row, col }。受け付けたら true
export function applyCommand(game, command, emit = () => {}) {
    if (game.phase !== 'play' || command?.type !== 'place') return false;
    const { slot, row, col } = command;
    const id = [0, 1, 2].includes(slot) ? game.tray[slot] : null;
    if (id === null || !canPlace(game.board, id, row, col)) return false;
    const { board, rows, cols } = placeOn(game.board, id, row, col);
    const n = rows.length + cols.length;
    game.board = board;
    game.tray[slot] = null;
    game.combo = n ? game.combo + 1 : 0;
    const gain = SHAPES[id].cells.length + clearPoints(n, game.combo);
    game.score += gain;
    game.lines += n;
    game.placed++;
    game.log.push([slot, row, col]);
    emit({ type: 'place', id, row, col, rows, cols, gain, combo: game.combo });
    if (game.tray.every(s => s === null)) {
        game.deal++;
        game.tray = dealFor(game.seed, game.deal, game.board, game.difficulty);
    }
    if (!game.tray.some(s => s !== null && fits(game.board, s))) {
        game.phase = 'over';
        emit({ type: 'over' });
    }
    return true;
}

export function replay(seed, difficulty, log) {
    const game = createGame(seed, difficulty);
    for (const [slot, row, col] of log) {
        if (!applyCommand(game, { type: 'place', slot, row, col })) throw new Error('記録を再現できません');
    }
    return game;
}

// 途中の保存を読む（記録から作り直す。読めなければ null）
export function restore(saved) {
    if (!saved || saved.v !== 1 || !Array.isArray(saved.log)) return null;
    try {
        const game = replay(saved.seed, saved.difficulty, saved.log);
        return game.phase === 'play' ? game : null;
    } catch {
        return null;
    }
}
