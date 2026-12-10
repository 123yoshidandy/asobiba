/**
 * 遊び方の図：盤と同じ部品（board-svg.js の点・art.js の駒）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤として組み、動ける先・取れる駒・動けないかは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goose')} の形で入れる（docs/help-pictures.md）
 *   場面：start / goose / step / jump / chain / trap / diag
 */

import { GOOSE, FOX, cellOf, gooseMoves, foxMoves, foxCanMove, applyMove, startBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 26;   // 図の点の大きさ（1点あたりの px）
const PAIR = 22;    // 前後を並べる図の点の大きさ

const sq = ([r, c]) => cellOf(r, c);
// 駒の [行, 列] の並びから盤を作る
const boardOf = (geese = [], fox = null) => {
    const board = Array(49).fill(0);
    geese.forEach(p => { board[sq(p)] = GOOSE; });
    if (fox) board[sq(fox)] = FOX;
    return board;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (piece, text) => `<span class="pic-who">${pieceSvg(piece)}${text}</span>`;
// 手の候補（Map：点 → 取る数）
const targetsOf = (moves) => new Map(moves.map(m => [m.path[1], m.caps.length]));
// 手を動かした後の盤
function played(board, move) {
    const after = [...board];
    applyMove(after, move);
    return after;
}

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(15), width: 200, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(FOX, 'きつね')}は真ん中に`,
        `${who(GOOSE, 'がちょう')}は下の3行と、横の両端に（15羽の場合）`,
        'がちょうは上へ進んで、きつねを追いつめる'
    ])}</div>`,

    // がちょう：前と横へ。後ろへは戻れない
    goose: () => {
        const board = boardOf([[4, 3], [4, 4]], [1, 3]);
        const moves = gooseMoves(board, 'ortho').filter(m => m.from === sq([4, 3]));
        return `<div class="pic">${panel(view(board, { rows: [0, 6], cols: [1, 5], selected: sq([4, 3]), targets: targetsOf(moves), label: 'がちょうの動き' }))}${caption([
            `${who(GOOSE, 'がちょう')}は、<b>前（上）か横</b>へ1つ`,
            '黒い点が、動ける先',
            '<b>後ろへは戻れません</b>'
        ])}</div>`;
    },

    // きつね：どの向きにも1歩
    step: () => {
        const board = boardOf([[4, 2], [3, 4]], [3, 3]);
        const moves = foxMoves(board, 'ortho', sq([3, 3])).filter(m => !m.caps.length);
        return `<div class="pic">${panel(view(board, { rows: [1, 5], cols: [1, 5], selected: sq([3, 3]), targets: targetsOf(moves), label: 'きつねの動き' }))}${caption([
            `${who(FOX, 'きつね')}は、<b>どの向きにも</b>1つ動ける（後ろへも）`,
            'がちょうのいる点には入れない'
        ])}</div>`;
    },

    // 飛び越えて取る
    jump: () => {
        const before = boardOf([[3, 3]], [3, 2]);
        const move = foxMoves(before, 'ortho', sq([3, 2])).find(m => m.caps.length === 1);
        const after = played(before, move);
        const options = { rows: [2, 4], cols: [1, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([3, 2]), targets: new Map([[move.to, 1]]) })}${arrow}${view(after, { ...options, last: { from: move.from, to: move.to, captured: move.caps } })}`)}${caption([
            `${who(FOX, 'きつね')}は、隣の${who(GOOSE, 'がちょう')}を<b>飛び越えて</b>、すぐ向こうの空いた点に着くと、取れる`,
            '向こうの点が埋まっていれば、飛び越えられない'
        ])}</div>`;
    },

    // 連続して飛ぶ
    chain: () => {
        const before = boardOf([[3, 1], [3, 3], [4, 4]], [3, 0]);
        const full = foxMoves(before, 'ortho', sq([3, 0])).find(m => m.caps.length === 2 && m.path.length === 3);
        const after = played(before, full);
        const options = { rows: [2, 5], cols: [0, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([3, 0]), path: full.path.slice(1) })}${arrow}${view(after, { ...options, last: { from: full.from, to: full.to, captured: full.caps } })}`)}${caption([
            '取ったあとも飛び越せるなら、<b>同じ番のうちに続けて</b>取れる',
            '途中で止まってもよい（押した着地点をもう一度押す）'
        ])}</div>`;
    },

    // 追いつめた
    trap: () => {
        // きつねを下の端に置いた場面：(6,3) の左右と上、その向こうまで埋まっている
        const cage = boardOf([[6, 2], [6, 4], [5, 3], [4, 3], [5, 2], [5, 4]], [6, 3]);
        const trapped = !foxCanMove(cage, 'ortho', sq([6, 3]));
        return `<div class="pic">${panel(view(cage, { rows: [3, 6], cols: [1, 5], win: trapped ? sq([6, 3]) : -1, label: '追いつめた' }))}${caption([
            `${who(FOX, 'きつね')}の隣がすべて${who(GOOSE, 'がちょう')}で、どこも飛び越せないと、動けない。<b>がちょうの勝ち</b>`,
            'がちょうが6羽より少なくなったら、きつねの勝ち'
        ])}</div>`;
    },

    // 斜めの線あり
    diag: () => {
        const board = boardOf([[4, 3], [4, 2]], [2, 3]);
        const moves = gooseMoves(board, 'diag').filter(m => m.from === sq([4, 2]));
        return `<div class="pic">${panel(view(board, { variant: 'diag', rows: [1, 5], cols: [1, 5], selected: sq([4, 2]), targets: targetsOf(moves), label: '斜めの線あり' }))}${caption([
            '<b>斜めの線あり</b>の盤では、線に沿って斜めにも動ける（がちょうは斜め前まで）',
            'きつねも、斜めに歩き・飛び越せる'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
