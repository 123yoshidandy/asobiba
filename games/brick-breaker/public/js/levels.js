/**
 * ステージ（自作の 10 面から、1 回の遊びで 3 面を使う）。DOM に触れない
 *
 * 1 行は 10 文字で、上の行から並べる。文字の意味：
 *   r o y g b p  1 回で壊れるブロック（赤・橙・黄・緑・青・紫。色は飾りで、壊れ方は同じ）
 *   2            2 回で壊れる（銀）
 *   3            3 回で壊れる（金）
 *   #            壊れない壁
 *   .            空き
 * どのステージも、壁だけで囲まれた壊せるブロックがない（levels のテストで確かめる）。難しさ（やさしい・ふつう・むずかしい）は、
 * ボールの速さ・パドルの幅・ライフ・アイテムの出やすさで変える（game.js の DIFFICULTIES）。ステージの形は、どの難しさも同じ
 */

export const COLS = 10;

// 自作の 10 面の形（ここに残す。遊ぶ面は下の PLAYED で選ぶ）
export const ALL_LEVELS = [
    {
        name: 'はじめの壁',
        rows: [
            'rrrrrrrrrr',
            'oooooooooo',
            'yyyyyyyyyy',
            'gggggggggg',
            'bbbbbbbbbb'
        ]
    },
    {
        name: 'ピラミッド',
        rows: [
            '....pp....',
            '...rrrr...',
            '..oooooo..',
            '.yyyyyyyy.',
            'gggggggggg'
        ]
    },
    {
        name: 'かたい島',
        rows: [
            '2222222222',
            '.rrrrrrrr.',
            '.oooooooo.',
            '2222222222',
            '.gggggggg.',
            '.bbbbbbbb.'
        ]
    },
    {
        name: '市松もよう',
        rows: [
            'r.r.r.r.r.',
            '.o.o.o.o.o',
            'y.y.y.y.y.',
            '.2.2.2.2.2',
            'g.g.g.g.g.',
            '.b.b.b.b.b'
        ]
    },
    {
        name: 'かべの谷',
        rows: [
            '#.rrrrrr.#',
            '#.oooooo.#',
            '#.222222.#',
            '#.gggggg.#',
            '#.bbbbbb.#',
            '..pppppp..'
        ]
    },
    {
        name: 'ハート',
        rows: [
            '..rr..rr..',
            '.rrrrrrrr.',
            '.rr2222rr.',
            '..rr22rr..',
            '...rrrr...',
            '....rr....'
        ]
    },
    {
        name: 'はしら',
        rows: [
            'g.b.g.b.g.',
            'g.b.g.b.g.',
            '2.3.2.3.2.',
            '2.3.2.3.2.',
            'r.o.y.p.r.'
        ]
    },
    {
        name: 'ダイヤの守り',
        rows: [
            '....33....',
            '...2222...',
            '..yyyyyy..',
            '.ggg##ggg.',
            'bbbb##bbbb',
            '.pppppppp.'
        ]
    },
    {
        name: 'ふたつの城',
        rows: [
            '3..2222..3',
            '3.pppppp.3',
            '3.oooooo.3',
            '2.yyyyyy.2',
            '2.gggggg.2',
            '#.bbbbbb.#'
        ]
    },
    {
        name: 'ラスボス',
        rows: [
            '3322332233',
            '2.#pppp#.2',
            '2.#oooo#.2',
            '3.yyyyyy.3',
            '..gggggg..',
            '2.bbbbbb.2'
        ]
    }
];

// 1 回の遊びで進む面（ALL_LEVELS の 1・5・10 番目：ただの壁 → 壁と硬いブロック → ラスボス の順に難しくなる）
const PLAYED = [0, 4, 9];
export const LEVELS = PLAYED.map(i => ALL_LEVELS[i]);

export const STAGES = LEVELS.length;

// ブロックの色の名前（1 回で壊れるもの）
export const COLOR_OF = { r: 'red', o: 'orange', y: 'yellow', g: 'green', b: 'blue', p: 'purple' };

// 文字から、盤の 1 マス（null か { ch, hp, max, wall }）を作る
export function brickOf(ch) {
    if (ch === '#') return { ch, hp: 0, max: 0, wall: true };
    if (ch === '2') return { ch, hp: 2, max: 2, wall: false };
    if (ch === '3') return { ch, hp: 3, max: 3, wall: false };
    if (COLOR_OF[ch]) return { ch, hp: 1, max: 1, wall: false };
    return null;
}

// 行の並びから、盤（行ごとの、COLS 個の配列）を作る
export const boardOf = (rows) => rows.map(row => Array.from({ length: COLS }, (_, c) => brickOf(row[c] ?? '.')));

// 壊せるブロックの数
export const countBreakable = (board) => board.reduce((sum, row) => sum + row.filter(cell => cell && !cell.wall).length, 0);

export const normalizeStage = (n) => {
    const value = Math.floor(Number(n));
    return Number.isFinite(value) ? Math.min(STAGES, Math.max(1, value)) : 1;
};
