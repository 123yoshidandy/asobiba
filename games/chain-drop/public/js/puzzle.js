/**
 * 連鎖の問題（DOM に触れない）。はじめの盤と、置く組の順が決まっていて、時間なしで置いて全部消す
 * 置き方は { x（軸の列）, rot（子の向き。game.js の OFFSETS） }。置いたあとの消え方は、ふだんと同じ
 */

import { COLS, VISIBLE, SPAWN_X, SPAWN_Y, OFFSETS, emptyBoard, index, landing, findGroups, settle } from './game.js';

export const PUZZLE_LEVELS = ['easy', 'normal', 'strong'];

export const MOVES = [0, 1, 2, 3].flatMap(rot => Array.from({ length: COLS }, (_, x) => ({ x, rot })))
    .filter(({ x, rot }) => x + OFFSETS[rot][0] >= 0 && x + OFFSETS[rot][0] < COLS);

// rows は上から下の順の文字列（'.' は空き、数字は色）
export function boardFromRows(rows) {
    const board = emptyBoard();
    rows.forEach((line, i) => [...line].forEach((ch, x) => { board[index(x, rows.length - 1 - i)] = ch === '.' ? 0 : Number(ch); }));
    return board;
}

export const pairFromText = (text) => ({ a: Number(text[0]), b: Number(text[1]) });

// 盤の上で、今の向きの組が落ちる前の形（画面の描画にも使う）
export const hovering = (pair, { x, rot }) => ({ x, y: SPAWN_Y, rot, a: pair.a, b: pair.b });

/** 置いて、消えるだけ消す。見える範囲に置けないときは null。steps は画面で順に見せる途中の盤 */
export function place(board, pair, move) {
    const dx = OFFSETS[move.rot]?.[0];
    if (dx === undefined || move.x < 0 || move.x >= COLS || move.x + dx < 0 || move.x + dx >= COLS) return null;
    const cells = landing({ board, cur: hovering(pair, move) });
    if (cells.some(c => c.y >= VISIBLE || board[index(c.x, c.y)])) return null;
    const next = board.slice();
    for (const c of cells) next[index(c.x, c.y)] = c.color;
    settle(next);
    const steps = [{ board: next.slice(), popping: [] }];
    let chain = 0;
    for (;;) {
        const groups = findGroups(next);
        if (!groups.length) return { board: next, chain, steps };
        chain++;
        const popping = groups.flatMap(g => g.cells);
        steps.push({ board: next.slice(), popping, chain });
        for (const c of popping) next[c] = 0;
        settle(next);
        steps.push({ board: next.slice(), popping: [] });
    }
}

export const isClear = (board) => board.every(v => !v);

/** 残りの組 pairs を順に置いて全部消す手順の1つ（[[x, rot], …]）。なければ null */
export function solve(board, pairs) {
    if (!pairs.length) return null;
    const seen = new Set();
    for (const move of MOVES) {
        const result = place(board, pairs[0], move);
        if (!result) continue;
        const key = result.board.join('');
        if (seen.has(key)) continue;
        seen.add(key);
        if (isClear(result.board)) return [[move.x, move.rot]];
        const rest = solve(result.board, pairs.slice(1));
        if (rest) return [[move.x, move.rot], ...rest];
    }
    return null;
}

/** 問題を moves の手まで進めた局面。合わない手があれば、その手前で止める */
export function playPuzzle(problem, moves = []) {
    let board = boardFromRows(problem.rows);
    const pairs = problem.pairs.map(pairFromText);
    const done = [];
    for (const [x, rot] of Array.isArray(moves) ? moves : []) {
        if (done.length >= pairs.length || isClear(board)) break;
        const result = place(board, pairs[done.length], { x, rot });
        if (!result) break;
        board = result.board;
        done.push([x, rot]);
    }
    return { board, pairs, moves: done, cleared: isClear(board), stuck: !isClear(board) && done.length >= pairs.length };
}

export const startMove = () => ({ x: SPAWN_X, rot: 0 });

// 左右に動かす・回す。はみ出すときは内側へ寄せる
export function shiftMove({ x, rot }, dir) {
    const dx = OFFSETS[rot][0];
    return { x: Math.max(Math.max(0, -dx), Math.min(COLS - 1 - Math.max(0, dx), x + dir)), rot };
}

export function turnMove({ x, rot }, dir) {
    return shiftMove({ x, rot: (rot + dir + 4) % 4 }, 0);
}
