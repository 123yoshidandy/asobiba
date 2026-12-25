/**
 * 遊び方の図：盤と同じ部品（board-svg.js の六角形のマス・石の絵）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤（11×11）として組み、隣・ブリッジ・つながりは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / neighbors / block / bridge / edge / win / reverse / swap
 */

import { SIZE, RED, BLUE, NEIGHBORS, BRIDGES, cellOf, rowOf, winPath, emptyBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { stoneSvg } from './art.js';

const SCALE = 15;   // 図のマスの大きさ（1単位あたりの px）

// [行, 列] の並びから盤を作る
const boardOf = (reds = [], blues = []) => {
    const board = emptyBoard();
    reds.forEach(([r, c]) => { board[cellOf(r, c)] = RED; });
    blues.forEach(([r, c]) => { board[cellOf(r, c)] = BLUE; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });

const SCENES = {
    // 盤全体：赤は上と下、青は左と右の辺をつなぐ
    goal: () => `<div class="pic">${panel(boardSvg({ board: boardOf(), width: 200, className: 'pic-board', label: '盤の全体' }))}${caption([
        `<span class="pic-who">${stoneSvg(RED)}赤</span>は<b>上の辺と下の辺</b>`,
        `<span class="pic-who">${stoneSvg(BLUE)}青</span>は<b>左の辺と右の辺</b>`,
        'をつなぐ'
    ])}</div>`,

    // 六角形のマスは、6つの隣と接している
    neighbors: () => {
        const center = [5, 4];
        const neighbors = NEIGHBORS[sq(center)];
        return `<div class="pic">${panel(view(boardOf([center]), { rows: [4, 6], cols: [3, 6], goal: neighbors, label: '石の6つの隣' }))}${caption([
            '点線の輪が、石の<b>6つの隣</b>',
            '左右・左上・右上・左下・右下'
        ])}</div>`;
    },

    // 行く手を止める：前に置くと、回り道になる
    block: () => {
        const red = [[2, 4], [3, 4], [4, 4]];
        const before = boardOf(red);
        const after = boardOf(red, [[5, 4]]);
        const options = { rows: [1, 6], cols: [2, 5] };
        // 赤の石の下の段で、まだ置ける隣（回り道の入り口）
        const ways = NEIGHBORS[sq([4, 4])].filter(n => rowOf(n) === 5 && !after[n]);
        return `<div class="pic">${panel(`${view(before, { ...options, goal: [sq([5, 4])] })}${arrow}${view(after, { ...options, put: [sq([5, 4])], goal: ways })}`)}${caption([
            '赤は下へ進みたい。青が<b>先に前を塞いだ</b>',
            '赤は、点線の輪のように<b>回り道</b>を使う'
        ])}</div>`;
    },

    // ブリッジ：共通の隣が2つとも空いた1つ飛ばし
    bridge: () => {
        const a = [4, 4];
        const b = [6, 3];
        const via = BRIDGES[sq(a)].find(([to]) => to === sq(b))?.slice(1) ?? [];
        const before = boardOf([a, b]);
        const [first, second] = via;
        const cut = boardOf([a, b], [[rowOf(first), first % SIZE]]);
        const fixed = boardOf([a, b, [rowOf(second), second % SIZE]], [[rowOf(first), first % SIZE]]);
        const options = { rows: [3, 7], cols: [1, 5] };
        return `<div class="pic">${panel(`${view(before, { ...options, goal: via })}${arrow}${view(cut, { ...options, put: [first], goal: [second] })}${arrow}${view(fixed, { ...options, put: [second] })}`)}${caption([
            '2つの石は、<b>共通の隣が2つとも空いて</b>いる（ブリッジ）',
            '青が片方を塞いでも、もう片方に置けば<b>つながる</b>'
        ])}</div>`;
    },

    // 辺の1つ手前の石は、辺とつながっているのと同じ
    edge: () => {
        const stone = [1, 5];
        const wall = NEIGHBORS[sq(stone)].filter(n => rowOf(n) === 0);
        return `<div class="pic">${panel(view(boardOf([stone]), { rows: [0, 2], cols: [3, 7], goal: wall, label: '辺のすぐ手前の石' }))}${caption([
            '辺の1つ手前の石は、辺との間の<b>2つのマス</b>が空いていれば、辺と<b>ブリッジ</b>でつながっている'
        ])}</div>`;
    },

    // 勝ち：2つの辺をつないだ道が金色に光る
    win: () => {
        const reds = [[0, 5], [1, 4], [2, 4], [3, 3], [4, 3], [5, 2], [6, 2], [7, 1], [8, 1], [9, 0], [10, 0]];
        const blues = [[1, 5], [2, 5], [3, 4], [4, 4], [5, 3], [6, 3], [7, 2], [4, 7], [6, 6], [8, 4]];
        const board = boardOf(reds, blues);
        return `<div class="pic">${panel(boardSvg({ board, win: winPath(board, RED) ?? [], width: 200, className: 'pic-board', label: '赤が上から下までつながった盤' }))}${caption([
            '赤が、上の辺から下の辺まで<b>ひと続き</b>につながった',
            'つないだ石が金色に光って、赤の勝ち'
        ])}</div>`;
    },

    // 逆ヘックス：つないでしまった方が負け
    reverse: () => {
        const reds = [[0, 5], [1, 4], [2, 4], [3, 3], [4, 3], [5, 2], [6, 2], [7, 1], [8, 1], [9, 0]];
        const blues = [[1, 5], [2, 5], [3, 4], [4, 4], [5, 3], [6, 3], [7, 2], [4, 7], [6, 6], [8, 4]];
        const after = boardOf([...reds, [10, 0]], blues);
        const options = { rows: [7, 10], cols: [0, 3] };
        return `<div class="pic">${panel(`${view(boardOf(reds, blues), { ...options, goal: [sq([10, 0])] })}${arrow}${view(after, { ...options, win: winPath(after, RED) ?? [] })}`)}${caption([
            '<b>逆ヘックス</b>：赤が最後の1マスに置くと、上下がつながる',
            'つないだ<b>赤の負け</b>。こういうマスは避ける'
        ])}</div>`;
    },

    // スワップ：2人の色が入れ替わる（1手目の石は盤に残る）
    swap: () => {
        const board = boardOf([[3, 3]]);
        const options = { rows: [2, 4], cols: [2, 5] };
        return `<div class="pic">${panel(`<span class="pic-step">${view(board, { ...options, put: [sq([3, 3])] })}<span class="pic-note">先手が1手目</span></span>${arrow}<span class="pic-step">${view(board, options)}<span class="pic-note">後手がスワップ</span></span>`)}${caption([
            `1手目の<span class="pic-who">${stoneSvg(RED)}</span>の石は盤に残り、<b>後手がその色を引き継ぐ</b>`,
            `先手は<span class="pic-who">${stoneSvg(BLUE)}</span>になって、次に打つ`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
