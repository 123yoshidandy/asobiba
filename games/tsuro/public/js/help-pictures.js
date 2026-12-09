/**
 * 遊び方の図：盤と同じ部品（art.js の tileGroup・trailPath・stoneSvg、盤の地と縁の印）で、盤の左上の角を切り取った小さな場面を描く
 * ui.js の遊び方の文字列に ${pic('…')} で入れる（docs/help-pictures.md）
 * 駒の行き先は、ゲームと同じ simulate で計算する（図と説明がルールと食い違わないように）
 *   場面：tile / play / push / ng / out
 */

import { tileGroup, tileSvg, trailPath, stoneSvg, pointXY, U, PAD, COLORS, COLOR_NAMES } from './art.js';
import { simulate, SIZE, SIDE, rowOf, colOf, HAND_SIZE, TILE_COUNT } from './tiles.js';

const ME = 0, OTHER = 2; // 朱と藍
const CELL_PX = 52;      // 図の中の1マスの大きさ（px）

// ui.js の OUTWARD と同じ（縁の印を外へ向けて引く）
const OUTWARD = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const name = (seat) => `<span class="dot" style="--c:${COLORS[seat]}"></span>${COLOR_NAMES[seat]}`;

/**
 * 盤の左上 w×h マスの切り取り
 *   tiles：{ cell: [tile, rot] }、stones：[seat, cell, p]（駒の今の位置）
 *   moves：simulate の結果（通った道を引き、行き先に駒か ✕ を置く）、target：これから置くマス
 */
function corner({ w = 2, h = 2, tiles = {}, stones = [], moves = [], target = null }) {
    const W = w * U, H = h * U;
    const parts = [`<rect x="${-PAD}" y="${-PAD}" width="${W + PAD + 6}" height="${H + PAD + 6}" rx="10" class="board-frame"/>`,
        `<rect x="0" y="0" width="${W + 6}" height="${H + 6}" class="board-face"/>`];
    for (let i = 1; i <= w; i++) parts.push(`<path d="M${i * U} 0V${H + 6}" class="grid"/>`);
    for (let i = 1; i <= h; i++) parts.push(`<path d="M0 ${i * U}H${W + 6}" class="grid"/>`);
    // 縁の印（上の辺と左の辺）
    for (let c = 0; c < w; c++) [0, 1].forEach(p => parts.push(mark(c, p)));
    for (let r = 0; r < h; r++) [6, 7].forEach(p => parts.push(mark(r * SIZE, p)));
    Object.entries(tiles).forEach(([cell, [tile, rot]]) => parts.push(tileGroup(tile, rot, colOf(+cell) * U, rowOf(+cell) * U)));
    if (target !== null) parts.push(`<rect x="${colOf(target) * U + 2}" y="${rowOf(target) * U + 2}" width="${U - 4}" height="${U - 4}" rx="7" class="target"/>`);
    moves.forEach(m => parts.push(`<path d="${trailPath(m.segs)}" class="trail" stroke="${COLORS[m.seat]}"/>`));
    stones.forEach(([seat, cell, p]) => parts.push(stoneSvg(seat, ...pointXY(cell, p), { r: 13 })));
    moves.forEach(m => {
        const last = m.segs.at(-1);
        const [x, y] = pointXY(last[0], last[2]);
        parts.push(m.out ? `<g class="cross" transform="translate(${x} ${y})"><path d="M-13 -13L13 13M13 -13L-13 13"/></g>` : stoneSvg(m.seat, x, y, { r: 13 }));
    });
    const vw = W + PAD + 6, vh = H + PAD + 6;
    return `<svg class="pic-board" viewBox="${-PAD} ${-PAD} ${vw} ${vh}" width="${Math.round(vw / U * CELL_PX)}" height="${Math.round(vh / U * CELL_PX)}" aria-hidden="true">${parts.join('')}</svg>`;
}

function mark(cell, p) {
    const [x, y] = pointXY(cell, p);
    const [ox, oy] = OUTWARD[SIDE[p]];
    return `<path d="M${x} ${y}l${ox * 10} ${oy * 10}" class="mark"/>`;
}

// 盤の上のタイルを並べ、cell に placed を置いたときの動き（ゲームと同じ計算）
function play(tiles, stones, cell, placed) {
    const board = Array(SIZE * SIZE).fill(null);
    Object.entries(tiles).forEach(([c, [tile, rot]]) => { board[+c] = { tile, rot }; });
    return simulate(board, stones.map(([seat, c, p]) => ({ seat, pos: { cell: c, p } })), cell, { tile: placed[0], rot: placed[1] });
}

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // タイル1枚：縁の8つの点を、4本の道が2つずつつなぐ
    tile: () => `<div class="pic">${panel(`<div class="pic-tiles">${[[12, 0], [30, 1], [7, 2]].map(([t, r]) => tileSvg(t, r, { cls: 'pic-tile' })).join('')}</div>`, 'どれも道が4本')}${caption([
        `タイルは${TILE_COUNT}枚、手札は${HAND_SIZE}枚`,
        '辺に2つずつ、8つの点を2つずつつなぐ'
    ])}</div>`,

    // 置く → 進む：駒の前のマスに置くと、道の終わりまで進む（すでにあるタイルも通る）
    play: () => {
        const tiles = { 1: [1, 0] };
        const stones = [[ME, 0, 0]];
        const moves = play(tiles, stones, 0, [3, 3]);
        return `<div class="pic"><div class="pic-row">${panel(corner({ tiles, stones, target: 0 }), '前のマスに置く')}${arrow}${panel(corner({ tiles: { ...tiles, 0: [3, 3] }, moves }), '道の終わりまで')}</div>${caption([
            `${name(ME)}の駒の前のマスに、手札の1枚を置く`,
            `つながった道を、タイルのないマスの前まで進む`
        ])}</div>`;
    },

    // そのタイルに面しているほかの駒も進む
    push: () => {
        const stones = [[ME, 0, 1], [OTHER, 0, 6]];
        const moves = play({}, stones, 0, [10, 1]);
        return `<div class="pic">${panel(corner({ tiles: { 0: [10, 1] }, moves }))}${caption([
            `${name(ME)}が置いたタイルに、${name(OTHER)}も面していた`,
            '→ 2つの駒がどちらも進む'
        ])}</div>`;
    },

    // 外に出る向きは、ほかに置き方がないときだけ
    ng: () => {
        const stones = [[ME, 0, 1]];
        const bad = play({}, stones, 0, [13, 1]);
        const good = play({}, stones, 0, [13, 0]);
        return `<div class="pic">${panel(corner({ w: 2, h: 1, tiles: { 0: [13, 1] }, moves: bad }), '<span class="pic-tag ng">✕ 外へ出る</span>')}${panel(corner({ w: 2, h: 1, tiles: { 0: [13, 0] }, moves: good }), '<span class="pic-tag ok">○ 残る</span>')}${caption([
            '同じタイルも、向きで行き先が変わる',
            '脱落する向きは、ほかに置き方がないときだけ'
        ])}</div>`;
    },

    // 脱落：盤の外に出る／2つの駒が出会う
    out: () => {
        const edge = play({}, [[ME, 0, 1]], 0, [13, 1]);
        const meet = play({}, [[ME, 0, 1], [OTHER, 0, 6]], 0, [5, 1]);
        return `<div class="pic">${panel(corner({ w: 1, h: 1, tiles: { 0: [13, 1] }, moves: edge }), '盤の外へ')}${panel(corner({ w: 1, h: 1, tiles: { 0: [5, 1] }, moves: meet }), '出会う')}${caption([
            '<span class="pic-tag ng">✕ 脱落</span>',
            `外に出た駒と、出会った2つの駒（${name(ME)}と${name(OTHER)}）`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
