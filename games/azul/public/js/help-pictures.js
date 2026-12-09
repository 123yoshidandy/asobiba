/**
 * 遊び方の図：盤面と同じ部品（工房・パターンライン・壁・床・タイルの図柄）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：board / take / first / place / ng / move / floor / bonus
 */

import { wallColor, wallColumn, FLOOR_PENALTIES, FIRST, BONUS } from './game.js';

const BLUE = 0, YELLOW = 1, RED = 2, BLACK = 3;

// main.js の tileSvg と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
const tile = (color, className = '') => `<svg class="tile ${className}" aria-hidden="true"><use href="#tile-${color === FIRST ? 'first' : color}"/></svg>`;
const tiles = (color, n) => Array.from({ length: n }, () => tile(color)).join('');

// パターンラインの1段（count 枚が右から埋まる。mark：'ng' で✕、'ok' で金の枠）
function line(row, color, count, mark = '') {
    const slots = [];
    for (let i = 0; i < 5; i++) {
        if (i < 4 - row) slots.push('<span class="slot void"></span>');
        else if (i >= 5 - count) slots.push(`<span class="slot filled">${tile(color)}</span>`);
        else slots.push('<span class="slot"></span>');
    }
    return `<div class="line${mark ? ` pic-${mark}` : ''}">${slots.join('')}</div>`;
}

// パターンラインの5段（rows[row] = [color, count]）
const lines = (rows = {}) => `<div class="lines">${[0, 1, 2, 3, 4].map(r => line(r, ...(rows[r] ?? [0, 0]))).join('')}</div>`;

// 壁（placed：置いたマス [row, col]、marks：金の枠で示すマス）
function wall(placed, marks = [], rows = [0, 1, 2, 3, 4]) {
    const has = (list, r, c) => list.some(([pr, pc]) => pr === r && pc === c);
    const cells = rows.map(r => [0, 1, 2, 3, 4].map(c => {
        const on = has(placed, r, c);
        return `<span class="cell${has(marks, r, c) ? ' fresh-static' : ''}">${tile(wallColor(r, c), on ? '' : 'ghost')}</span>`;
    }).join('')).join('');
    return `<div class="wall">${cells}</div>`;
}

// 床（items：左から置いたタイル）
const floor = (items) => `<div class="floor">${FLOOR_PENALTIES.map((penalty, i) => {
    const item = items[i];
    return `<span class="fcell"><span class="slot${item === undefined ? '' : ' filled'}">${item === undefined ? '' : tile(item)}</span><span class="pen">${penalty}</span></span>`;
}).join('')}</div>`;

// 工房（picked の色を持ち上げ、ほかを薄くする）
const factory = (list, picked) => `<div class="factory">${list.map(color => {
    const state = picked === undefined ? '' : color === picked ? ' picked' : ' dim';
    return `<span class="ftile${state}">${tile(color)}</span>`;
}).join('')}</div>`;

// 中央（groups：[color, 枚数]。first で先手マーカーも置く）
const center = (groups, { first = false, picked } = {}) => `<div class="pic-center"><span class="pic-note">中央</span>${first ? `<span class="pic-chip${picked !== undefined ? ' picked' : ''}">${tile(FIRST)}</span>` : ''}${groups.map(([color, n]) =>
    `<span class="pic-chip${picked === undefined ? '' : color === picked ? ' picked' : ' dim'}">${tile(color)}<b>${n}</b></span>`).join('')}</div>`;

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';

const SCENES = {
    // 盤の見方：左のパターンライン・右の壁・下の床
    board: () => `<div class="pic pic-stack">${panel(`<div class="pic-labeled"><span class="pic-note">パターンライン</span>${lines({ 1: [RED, 1], 3: [BLUE, 4] })}</div>
        <div class="pic-labeled"><span class="pic-note">壁</span>${wall([[0, 0], [0, 1], [1, 1], [2, 3]])}</div>`)}
        ${panel(floor([YELLOW]), '床（1枚ごとに失点）')}</div>`,

    // 工房から1色を全部取り、残りは中央へ
    take: () => `<div class="pic">${panel(factory([BLUE, RED, BLUE, YELLOW], BLUE))}${caption([
        `${tiles(BLUE, 2)} 青を2枚とも取る`,
        `${tile(RED)}${tile(YELLOW)} 残りは中央へ`
    ])}</div>`,

    // 中央から最初に取った人は、先手マーカーも取って床へ
    first: () => `<div class="pic">${center([[RED, 2], [YELLOW, 1]], { first: true, picked: RED })}${caption([
        `${tiles(RED, 2)} 赤を全部取る`,
        `${tile(FIRST)} 先手マーカーは床へ（−1）`
    ])}</div>`,

    // 3段目に青を4枚：3枚が入り、入りきらない1枚は床へ
    place: () => `<div class="pic"><div class="pic-panel pic-col"><div class="lines pic-one">${line(2, BLUE, 3, 'ok')}</div>${floor([BLUE])}</div>${caption([
        `${tiles(BLUE, 4)} 4枚取った`,
        '3段目に3枚、あふれた1枚は床へ'
    ])}</div>`,

    // 壁の同じ段にもうある色は、その段に置けない
    ng: () => `<div class="pic">${panel(`<div class="lines pic-one">${line(2, BLUE, 0, 'ng')}</div>${NG}${wall([[2, wallColumn(2, BLUE)]], [[2, wallColumn(2, BLUE)]], [2])}`)}${caption([
        `壁の3段目にもう${tile(BLUE)}がある`,
        `→ 3段目に${tile(BLUE)}は置けない`
    ])}</div>`,

    // ラウンドの終わり：埋まった段から1枚を壁の同じ色へ。残りは箱へ
    move: () => {
        const col = wallColumn(1, RED);
        return `<div class="pic">${panel(`<div class="lines pic-one">${line(1, RED, 2)}</div>${arrow}${wall([[1, col]], [[1, col]], [1])}`)}${caption([
            '埋まった段から1枚を壁へ',
            `残りの${tile(RED)}は箱へ`
        ])}</div>`;
    },

    // 床の失点：左から −1 −1 −2 …
    floor: () => `<div class="pic">${panel(floor([RED, RED, FIRST]))}${caption(['3枚なら', '−1 −1 −2 = <b>−4点</b>'])}</div>`,

    // ゲームの終わりのボーナス
    bonus: () => {
        const all = [0, 1, 2, 3, 4];
        const row = all.map(c => [2, c]);
        const column = all.map(r => [r, 1]);
        const color = all.map(r => [r, wallColumn(r, BLACK)]);
        const item = (cells, text, points) => `<div class="pic-bonus">${panel(wall(cells, cells))}<span>${text} <b>+${points}</b></span></div>`;
        return `<div class="pic pic-bonus-row">${item(row, '横1列', BONUS.row)}${item(column, '縦1列', BONUS.column)}${item(color, '同じ色5枚', BONUS.color)}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
