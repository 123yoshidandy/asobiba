/**
 * 遊び方の図：盤と同じ部品（board-svg.js の点・art.js の駒）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤として組み、動ける先・取れる駒・動けないかは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goat')} の形で入れる（docs/help-pictures.md）
 *   場面：start / place / goat / step / jump / lines / trap
 */

import { GOAT, TIGER, TIGER_START, POINTS, cellOf, rowOf, colOf, goatMoves, tigerMovesFrom, tigerCanMove, applyMove, startBoard, TIGER_SIDE } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 26;   // 図の点の大きさ（1点あたりの px）
const PAIR = 24;    // 前後を並べる図の点の大きさ

const sq = ([r, c]) => cellOf(r, c);
// 駒の [行, 列] の並びから盤を作る
const boardOf = (goats = [], tigers = []) => {
    const board = Array(25).fill(0);
    goats.forEach(p => { board[sq(p)] = GOAT; });
    tigers.forEach(p => { board[sq(p)] = TIGER; });
    return board;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (piece, text) => `<span class="pic-who">${pieceSvg(piece)}${text}</span>`;
// 手の候補（Map：点 → 取るなら 1）
const targetsOf = (moves) => new Map(moves.map(m => [m.to, m.over >= 0 ? 1 : 0]));
// 手を動かした後の盤
function played(board, move, side) {
    const after = [...board];
    applyMove(after, move, side);
    return after;
}

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 190, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(TIGER, 'トラ')}4頭は、<b>四隅</b>から始まる`,
        `${who(GOAT, 'ヤギ')}20頭は、手元にある（盤は空き）`,
        '<b>ヤギが先手</b>'
    ])}</div>`,

    // ヤギを置く：空いている点のどこへでも
    place: () => {
        const board = boardOf([[2, 2], [1, 2], [3, 1]], TIGER_START.map(i => [Math.floor(i / 5), i % 5]));
        const moves = goatMoves(board, 17);
        return `<div class="pic">${panel(view(board, { targets: targetsOf(moves), label: 'ヤギを置く' }))}${caption([
            `${who(GOAT, 'ヤギ')}は、手元のヤギを<b>空いている点のどこかに1頭</b>置く`,
            '黒い点が、置ける点',
            '20頭を置き終えるまでは、盤の上のヤギは動かせない'
        ])}</div>`;
    },

    // ヤギを動かす：置き終えたら、隣の空き点へ
    goat: () => {
        const board = boardOf([[2, 2], [2, 3], [3, 2]], [[1, 1]]);
        const moves = goatMoves(board, 0).filter(m => m.from === sq([2, 2]));
        return `<div class="pic">${panel(view(board, { rows: [0, 4], cols: [0, 4], selected: sq([2, 2]), targets: targetsOf(moves), label: 'ヤギの動き' }))}${caption([
            `置き終えたら、${who(GOAT, 'ヤギ')}は<b>線でつながった隣の空き点</b>へ1つ動かす`,
            '斜めの線の通る点からは、斜めにも動ける'
        ])}</div>`;
    },

    // トラの歩き
    step: () => {
        const board = boardOf([[3, 2], [2, 1]], [[2, 2]]);
        const moves = tigerMovesFrom(board, sq([2, 2])).filter(m => m.over < 0);
        return `<div class="pic">${panel(view(board, { selected: sq([2, 2]), targets: targetsOf(moves), label: 'トラの歩き' }))}${caption([
            `${who(TIGER, 'トラ')}は、線でつながった隣の空き点へ1つ歩く`,
            '駒のいる点には入れない'
        ])}</div>`;
    },

    // 飛び越えて取る
    jump: () => {
        const before = boardOf([[2, 2]], [[2, 1]]);
        const move = tigerMovesFrom(before, sq([2, 1])).find(m => m.over >= 0);
        const after = played(before, move, TIGER_SIDE);
        const options = { rows: [1, 3], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([2, 1]), targets: new Map([[move.to, 1]]) })}${arrow}${view(after, { ...options, last: { from: move.from, to: move.to, captured: [move.over] } })}`)}${caption([
            `${who(TIGER, 'トラ')}は、隣の${who(GOAT, 'ヤギ')}を<b>飛び越えて</b>、すぐ向こうの空いた点に着くと、取れる（1手に1頭まで）`,
            '向こうの点が埋まっていたり、盤の外なら、飛び越えられない'
        ])}</div>`;
    },

    // 斜めの線は、市松の点だけ
    lines: () => {
        const even = POINTS.filter(p => (rowOf(p) + colOf(p)) % 2 === 0);
        return `<div class="pic">${panel(view(Array(25).fill(0), { goal: even, label: '斜めの線' }))}${caption([
            '<b>斜めの線</b>は、点線の輪の13点（四隅・中央・各辺の真ん中など）を結ぶものだけ',
            'それ以外の点では、縦と横にしか動けない'
        ])}</div>`;
    },

    // 追いつめた
    trap: () => {
        const cage = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [2, 2]], [[0, 0]]);
        const trapped = !tigerCanMove(cage);
        return `<div class="pic">${panel(view(cage, { rows: [0, 2], cols: [0, 2], win: trapped ? sq([0, 0]) : -1, label: '追いつめた' }))}${caption([
            `${who(TIGER, 'トラ')}の隣がすべて${who(GOAT, 'ヤギ')}で、その向こうも埋まっていると、動けない`,
            '4頭すべてを動けなくすれば、<b>ヤギの勝ち</b>。ヤギを5頭取られたら、トラの勝ち'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
