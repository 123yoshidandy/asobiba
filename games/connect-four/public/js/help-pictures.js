/**
 * 遊び方の図：盤と同じ部品（青い盤の穴・コマの絵）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤（7×6）として組み、落ちる先・4つ並ぶかどうかは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('drop')} の形で入れる（docs/help-pictures.md）
 *   場面：drop / full / lines / block / double / three
 */

import { discSvg } from './art.js';
import { ROWS, RED, YELLOW, GREEN, applyDrop, dropRow, winLineAt, cellOf } from './rules.js';

// 6行の文字列（上の段から。R 赤・Y 黄・G 緑・. 空き）から、盤（42マス）を作る
const boardOf = (rows) => rows.flatMap(row => [...row].map(ch => (ch === 'R' ? RED : ch === 'Y' ? YELLOW : ch === 'G' ? GREEN : 0)));

// 盤の一部（rows・cols は両端を含む範囲）を描く。win：金の輪、put：いま落としたコマ、goal：次に落とすと4つ並ぶ穴、heads：列の上の印
function view(board, { rows: [r0, r1], cols: [c0, c1], win = [], put = [], goal = [], heads = {} }) {
    const hasHead = Object.keys(heads).length > 0;
    const cells = [];
    if (hasHead) for (let c = c0; c <= c1; c++) cells.push(`<span class="pic-head">${heads[c] ?? ''}</span>`);
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = cellOf(r, c);
            const color = board[sq];
            const cls = `pic-slot${win.includes(sq) ? ' win' : ''}${put.includes(sq) ? ' put' : ''}`;
            const inner = color ? discSvg(color) : goal.includes(sq) ? '<span class="pic-goal"></span>' : '';
            cells.push(`<span class="${cls}">${inner}</span>`);
        }
    }
    return `<span class="pic-board" style="grid-template-columns: repeat(${c1 - c0 + 1}, var(--pc))" aria-hidden="true">${cells.join('')}</span>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 列 col に color が落ちたあとの盤と、止まったマス
const dropped = (board, col, color) => applyDrop(board, col, color);

const SCENES = {
    // 列を選ぶと、一番下の空きに止まる
    drop: () => {
        const before = boardOf(['.......', '.......', '.......', '...R...', '...Y...', '..RY...']);
        const { board, sq } = dropped(before, 3, RED);
        const range = { rows: [2, 5], cols: [2, 4] };
        return `<div class="pic">${panel(`${view(before, { ...range, heads: { 3: '▼' } })}${arrow}${view(board, { ...range, put: [sq] })}`)}${caption([
            '選んだ列の<b>一番下の空き</b>に止まる',
            `ここでは下から${ROWS - dropRow(before, 3)}段目`
        ])}</div>`;
    },

    // いっぱいの列には落とせない
    full: () => {
        const board = boardOf(['R......', 'Y......', 'R......', 'Y......', 'R......', 'Y......']);
        return `<div class="pic">${panel(view(board, { rows: [0, 5], cols: [0, 1], heads: { 0: '<span class="pic-x">✕</span>', 1: '▼' } }))}${caption([
            '<b>いっぱいの列</b>（左）には落とせない',
            '右の列は、まだ落とせる'
        ])}</div>`;
    },

    // 横・縦・斜めの4つ。並んだコマを金の輪で囲む
    lines: () => {
        const horizontal = boardOf(['.......', '.......', '.......', '.......', '.......', 'RRRR...']);
        const vertical = boardOf(['.......', '.......', 'Y......', 'Y.R....', 'YRR....', 'YRYR...']);
        const diagonal = boardOf(['.......', '.......', '...R...', '..RY...', '.RYY...', 'RYRY...']);
        const line = (board, sq) => winLineAt(board, sq) ?? [];
        return `<div class="pic">${panel(`${view(horizontal, { rows: [4, 5], cols: [0, 3], win: line(horizontal, cellOf(5, 0)) })}${view(vertical, { rows: [2, 5], cols: [0, 1], win: line(vertical, cellOf(5, 0)) })}${view(diagonal, { rows: [2, 5], cols: [0, 3], win: line(diagonal, cellOf(5, 0)) })}`)}${caption([
            '<b>横・縦・斜め</b>のどれでも、4つそろえば勝ち'
        ])}</div>`;
    },

    // 3つ並んだら、続きの列に先に落として止める（左は黄が塞いでいる）
    block: () => {
        const before = boardOf(['.......', '.......', '.......', '.......', '.......', 'YRRR...']);
        const threat = dropped(before, 4, RED);
        const { board, sq } = dropped(before, 4, YELLOW);
        const range = { rows: [4, 5], cols: [0, 4] };
        return `<div class="pic">${panel(`${view(before, { ...range, goal: winLineAt(threat.board, threat.sq) ? [threat.sq] : [], heads: { 4: '▼' } })}${arrow}${view(board, { ...range, put: [sq] })}`)}${caption([
            '赤が3つ並んだ。右に赤を落とすと4つになる',
            '黄が<b>先に落として止める</b>'
        ])}</div>`;
    },

    // 3人：次の人（黄）が先に止める
    three: () => {
        const board = boardOf(['.......', '.......', '.......', '.......', '...G...', 'YRRRG..']);
        const disc = (color) => `<span class="pic-slot">${discSvg(color)}</span>`;
        return `<div class="pic">${panel(`<span class="pic-board" style="grid-template-columns: repeat(3, var(--pc))" aria-hidden="true">${disc(1)}${disc(2)}${disc(3)}</span>`)}${panel(view(board, { rows: [4, 5], cols: [0, 4] }))}${caption([
            '<b>赤 → 黄 → 緑</b>の順に打つ',
            '緑（四角のしるし）が、赤の4つ目を止めた'
        ])}</div>`;
    },

    // 両側があいた3つ：片方を止められても、もう片方で4つ
    double: () => {
        const board = boardOf(['.......', '.......', '.......', '.......', '.......', '.RRR...']);
        const goals = [0, 4].map(col => dropped(board, col, RED)).filter(d => d && winLineAt(d.board, d.sq)).map(d => d.sq);
        return `<div class="pic">${panel(view(board, { rows: [5, 5], cols: [0, 4], goal: goals }))}${caption([
            '<b>両側があいた3つ</b>は、どちらに落としても4つになる',
            '片方を止められても、もう片方で勝ち'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
