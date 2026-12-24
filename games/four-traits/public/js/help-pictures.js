/**
 * 遊び方の図：盤と同じ駒の絵で、小さな場面を描く。ui.js の renderHelp で ${pic('win')} の形で入れる
 * 図のそろい方は、ゲームの判定（rules.js）から計算する
 *   場面：traits / turn / win / square / draw
 */

import { miniBoard, pieceSvg } from './art.js';
import { TRAITS, winningGroup, initialBoard, pieceName } from './rules.js';

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 場面の盤と、そろった印
export function scene(pieces, last, square = false) {
    const board = initialBoard();
    Object.entries(pieces).forEach(([c, p]) => { board[c] = p; });
    const found = winningGroup(board, last, square);
    const marks = Object.fromEntries((found?.cells ?? []).map(c => [c, 'win']));
    return { html: miniBoard({ pieces, marks }), found };
}

const names = (found) => (found?.traits ?? []).map(i => TRAITS[i].label).join('・');

const SCENES = {
    // 4つの特徴：1つだけ違う駒を2つずつ並べる
    traits: () => {
        const pairs = [['色', 2, 3], ['高さ', 8, 10], ['形', 3, 7], ['穴', 2, 10]];
        const rows = pairs.map(([label, a, b]) => `<div class="pic-pair"><b>${label}</b>${pieceSvg(a)}<span>と</span>${pieceSvg(b)}</div>`).join('');
        return `<div class="pic"><div class="pic-pairs">${rows}</div>${caption([
            '駒は<b>16個</b>。色・高さ・形・穴の4つが2通りずつで、全部違います',
            `例：${pieceName(10)}`
        ])}</div>`;
    },

    // 手番：渡された駒を置いて、次の駒を選ぶ
    turn: () => `<div class="pic">${panel(`<span class="pic-hand">${pieceSvg(14)}</span>${arrow}${miniBoard({ pieces: { 5: 14 } })}${arrow}<span class="pic-hand">${pieceSvg(1)}</span>`)}${caption([
        '相手が選んだ駒を、空いたマスに<b>置く</b>',
        '続けて、<b>相手に渡す駒を選ぶ</b>'
    ])}</div>`,

    // 勝ち：横と斜め
    win: () => {
        const row = scene({ 4: 2, 5: 3, 6: 10, 7: 15 }, 7);
        const diag = scene({ 0: 4, 5: 5, 10: 12, 15: 1, 1: 9 }, 15);
        return `<div class="pic">${panel(`${row.html}${diag.html}`)}${caption([
            `縦・横・斜めの4マスに、<b>同じ特徴の駒が4つ</b>並んだら、置いた人の勝ち`,
            `左は「${names(row.found)}」、右は「${names(diag.found)}」がそろっています`,
            '駒はどちらの物でもありません。相手が並べた駒も使えます'
        ])}</div>`;
    },

    square: () => {
        const box = scene({ 5: 2, 6: 3, 9: 6, 10: 11 }, 10, true);
        return `<div class="pic">${panel(box.html)}${caption([
            '「2×2 も」を選ぶと、<b>2×2 の四角</b>の4つがそろっても勝ち',
            `この図は「${names(box.found)}」がそろっています`
        ])}</div>`;
    },

    draw: () => `<div class="pic">${caption(['16個を置いてもそろわなければ、<b>引き分け</b>です'])}</div>`
};

export const pic = (name) => SCENES[name]();
