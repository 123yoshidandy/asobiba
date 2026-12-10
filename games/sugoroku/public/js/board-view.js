/**
 * 盤の描画部品（画面と、遊び方の図の両方が使う）
 * 盤は5列で、ふりだし（0）を下の左から右へ、次の段は右から左へ、と折り返しながら上へ登る。ゴールは一番上
 * マスは盤の箱の中に割合（%）で置く。駒も同じ割合で置くので、盤の幅が変わっても位置は変わらない
 */

import { iconSvg, flagSvg } from './art.js';
import { goalIndex, describeFx, shortFx } from './boards.js';

export const COLS = 5;
export const rowsOf = (count) => Math.ceil(count / COLS);

// マス index の、盤の上の列と行（行は上から数える。ふりだしは一番下の段）
export function gridPos(index, count) {
    const rows = rowsOf(count);
    const r = Math.floor(index / COLS);
    const c = index % COLS;
    return { col: r % 2 === 0 ? c : COLS - 1 - c, row: rows - 1 - r, rows };
}

// 駒を置く位置（盤の箱の中の割合）。同じマスに何人いても重ならないよう、席ごとに置く場所を変える
const SEAT_OFFSET = [[-0.22, 0.04], [0.22, 0.04], [-0.22, 0.3], [0.22, 0.3]];
export function tokenPosition(seat, index, count) {
    const { col, row, rows } = gridPos(index, count);
    const [dx, dy] = SEAT_OFFSET[seat % 4];
    return { left: (col + 0.5 + dx) / COLS * 100, top: (row + 0.5 + dy) / rows * 100 };
}

const FX_CLASS = { fwd: 'good', again: 'good', warp: 'good', back: 'bad', start: 'bad', skip: 'rest', choice: 'choice' };
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// マス1つ。position を渡すと、盤の箱の中に割合で置く（遊び方の図では渡さず、大きさは CSS の --cell で決める）
export function cellHtml(cell, index, { start = false, goal = false, position = null } = {}) {
    const fx = cell.fx;
    const kind = goal ? 'goal' : start ? 'start' : fx ? FX_CLASS[fx.type] : 'plain';
    const badge = goal ? 'ゴール' : start ? 'ふりだし' : shortFx(fx);
    const title = `${cell.name}${fx ? `：${describeFx(fx)}` : ''}`;
    const style = position
        ? ` style="left:${position.col * 100 / COLS}%;top:${position.row * 100 / position.rows}%;width:${100 / COLS}%;height:${100 / position.rows}%"`
        : '';
    return `<div class="cell k-${kind}" data-cell="${index}"${style} title="${escapeHtml(title)}">
        <div class="cell-in">
            <span class="cell-no">${index}</span>
            ${badge ? `<span class="cell-fx">${escapeHtml(badge)}</span>` : ''}
            <span class="cell-icon">${goal || start ? flagSvg : iconSvg(cell.icon)}</span>
            <span class="cell-name">${escapeHtml(cell.name)}</span>
        </div>
    </div>`;
}

// 盤全体：道（マスの中心をつなぐ線）と、すべてのマス
export function boardHtml(board) {
    const count = board.cells.length;
    const goal = goalIndex(board);
    const rows = rowsOf(count);
    const points = board.cells.map((_, i) => {
        const { col, row } = gridPos(i, count);
        return `${col + 0.5},${row + 0.5}`;
    }).join(' ');
    const road = `<svg class="road" viewBox="0 0 ${COLS} ${rows}" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="${points}" class="road-wide"/><polyline points="${points}" class="road-dash"/></svg>`;
    const cells = board.cells.map((cell, i) => cellHtml(cell, i, { start: i === 0, goal: i === goal, position: gridPos(i, count) })).join('');
    return road + cells;
}
