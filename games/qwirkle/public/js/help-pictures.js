/**
 * 遊び方の図：盤と同じタイル（art.js の tileGroup。形は #shape-* の symbol）で、小さな場面を描く
 * help.js の文字列に ${pic('…')} で入れる（docs/help-pictures.md）
 * 列になれるか・置けるか・得点は、ゲームと同じ isValidLine・checkPlacements から引く
 *   場面：place / ng / lines / score / qwirkle
 */

import { tileGroup } from './art.js';
import { COLORS, SHAPES, QWIRKLE_BONUS, keyOf, isValidLine, checkPlacements } from './board.js';

const RED = 0, YELLOW = 2, GREEN = 3, BLUE = 4, PURPLE = 5;
const CIRCLE = 0, CROSS = 1, DIAMOND = 2, SQUARE = 3, STAR = 4, CLOVER = 5;
const T = (color, shape) => color * 6 + shape;
const CELL = 30; // 図の中の1マスの大きさ（px）

// 盤の切り取り。board：[[x, y, tile]]（置いてあるタイル）、placed：今置くタイル（金の枠）
function grid(board, placed, { w, h }) {
    const tiles = board.map(([x, y, t]) => tileGroup(t, x * CELL, y * CELL, CELL))
        .concat(placed.map(([x, y, t]) => tileGroup(t, x * CELL, y * CELL, CELL, 'pending')));
    return `<svg class="pic-board" viewBox="-2 -2 ${w * CELL + 4} ${h * CELL + 4}" width="${w * CELL + 4}" height="${h * CELL + 4}" aria-hidden="true">${tiles.join('')}</svg>`;
}

// ゲームと同じ判定で、置いたときの結果を出す
function check(board, placed) {
    const map = new Map(board.map(([x, y, t]) => [keyOf(x, y), t]));
    return checkPlacements(map, placed.map(([x, y, tile]) => ({ x, y, tile })));
}

const name = (t) => `${COLORS[Math.floor(t / 6)]}の${SHAPES[t % 6]}`;
const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-tag ok">○</span>';
const NG = '<span class="pic-tag ng">✕</span>';

// 赤の列（円・クロス・ひし形）
const ROW = [[0, 0, T(RED, CIRCLE)], [1, 0, T(RED, CROSS)], [2, 0, T(RED, DIAMOND)]];

const SCENES = {
    // 同じ列の上に、すでにあるタイルに接して置く
    place: () => {
        const placed = [[3, 0, T(RED, SQUARE)], [4, 0, T(RED, STAR)]];
        const result = check(ROW, placed);
        return `<div class="pic">${panel(grid(ROW, placed, { w: 5, h: 1 }), '金の枠が今置いた2枚')}${caption([
            `${name(placed[0][2])}と${name(placed[1][2])}を、赤の列の続きに`,
            `5枚の列 → <b>${result.score}点</b>`
        ])}</div>`;
    },

    // 1本の線の上にない置き方はできない
    ng: () => {
        const placed = [[3, 0, T(RED, SQUARE)], [1, 1, T(RED, STAR)]];
        const result = check(ROW, placed);
        return `<div class="pic">${panel(grid(ROW, placed, { w: 4, h: 2 }), `${NG} 置けない`)}${caption([
            '同じ赤でも、横と縦に分けては置けない',
            result.error
        ])}</div>`;
    },

    // 列になれる並び・なれない並び
    lines: () => {
        const rows = [
            [[T(RED, CIRCLE), T(RED, STAR), T(RED, SQUARE)], '同じ色・形が全部違う'],
            [[T(YELLOW, STAR), T(GREEN, STAR), T(PURPLE, STAR)], '同じ形・色が全部違う'],
            [[T(BLUE, CIRCLE), T(BLUE, CIRCLE)], '同じタイルが2枚'],
            [[T(BLUE, CIRCLE), T(RED, SQUARE)], '色も形も違う']
        ];
        const body = rows.map(([tiles, text]) => `<div class="pic-line">${isValidLine(tiles) ? OK : NG}${grid(tiles.map((t, i) => [i, 0, t]), [], { w: 3, h: 1 })}<span>${text}</span></div>`).join('');
        return `<div class="pic">${panel(body)}</div>`;
    },

    // 縦と横にまたがれば、両方の列の枚数が入る
    score: () => {
        const board = [[0, 0, T(RED, CIRCLE)], [1, 0, T(RED, CROSS)], [1, 1, T(GREEN, CROSS)], [2, 1, T(GREEN, DIAMOND)]];
        const placed = [[2, 0, T(RED, DIAMOND)]];
        const result = check(board, placed);
        const [a, b] = result.lines.map(l => l.length);
        return `<div class="pic">${panel(grid(board, placed, { w: 3, h: 2 }))}${caption([
            `${name(placed[0][2])}を1枚置くと`,
            `横の列 ${a}枚 ＋ 縦の列 ${b}枚`,
            `→ <b>${result.score}点</b>`
        ])}</div>`;
    },

    // 6枚の列（クワークル）はボーナス
    qwirkle: () => {
        const board = [CIRCLE, CROSS, DIAMOND, SQUARE, STAR].map((s, i) => [i, 0, T(BLUE, s)]);
        const placed = [[5, 0, T(BLUE, CLOVER)]];
        const result = check(board, placed);
        return `<div class="pic">${panel(grid(board, placed, { w: 6, h: 1 }), 'クワークル')}${caption([
            `6枚 ＋ ボーナス${QWIRKLE_BONUS} → <b>${result.score}点</b>`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
