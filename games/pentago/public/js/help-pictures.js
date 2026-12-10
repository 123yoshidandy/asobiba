/**
 * 遊び方の図：盤と同じ部品（board-svg.js の小盤・石の絵）で、場面を描く
 * 場面の盤は本物の盤（6×6）として組み、並び・回転は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / turn / rotate / win / both
 */

import { BLACK, WHITE, rotated, fiveLines, emptyBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { stoneSvg } from './art.js';

const SIZE_PX = 150;   // 図の盤の大きさ（px）

const boardOf = (blacks = [], whites = []) => {
    const board = emptyBoard();
    blacks.forEach(sq => { board[sq] = BLACK; });
    whites.forEach(sq => { board[sq] = WHITE; });
    return board;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const step = (svg, note) => `<span class="pic-step">${svg}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, plain: true, width: SIZE_PX, className: 'pic-board', ...options });
const who = (color, text) => `<span class="pic-who">${stoneSvg(color)}${text}</span>`;

// 右上の小盤を反時計回りに回すと、黒が1行目に5つ並ぶ場面（黒の 5・11 が 3・4 に動く）
const ROTATE_BLACK = [0, 1, 2, 5, 11];
const ROTATE_WHITE = [7, 13, 20, 26, 33];
const ROTATE_BEFORE = boardOf(ROTATE_BLACK, ROTATE_WHITE);
const ROTATE_AFTER = rotated(ROTATE_BEFORE, 1, 'ccw');

const SCENES = {
    // 盤全体：4枚の小盤。斜めに5つ並んだ形
    goal: () => {
        const board = boardOf([0, 7, 14, 21, 28, 5, 20], [1, 8, 13, 15, 22, 27, 33]);
        return `<div class="pic">${panel(view(board, { winLines: fiveLines(board), label: '黒が斜めに5つ並んだ盤' }))}${caption([
            `盤は、3×3 の<b>4枚の小盤</b>に分かれている`,
            `${who(BLACK, '黒')}が斜めに<b>5つ</b>並んだ（光っている石）`,
            '縦・横・斜めのどれでもよい'
        ])}</div>`;
    },

    // 1手は2段：置く→回す
    turn: () => {
        const base = boardOf([0, 8, 14, 22], [1, 7, 16, 28]);
        const putSq = 9;
        return `<div class="pic">${panel(
            `${step(view(base, { put: [putSq], pending: { sq: putSq, color: BLACK }, label: '石を置くマス' }), '① 石を置く')}${arrow}${step(view(base, { pending: { sq: putSq, color: BLACK }, arrows: true, plain: false, label: '回すボタン' }), '② 回す小盤と向きを選ぶ')}`
        )}${caption([
            '空きマスを押すと、置く石が出る',
            '盤の四方の<b>8つのボタン</b>で、回す小盤と向き（時計回り・反時計回り）を選ぶ',
            '回さずに終えることは<b>できない</b>'
        ])}</div>`;
    },

    // 回すと、小盤の中の石がぜんぶ一緒に動く
    rotate: () => `<div class="pic">${panel(
        `${step(view(ROTATE_BEFORE, { lastQuad: 1, label: '回す前の盤' }), '回す前')}${arrow}${step(view(ROTATE_AFTER, { winLines: fiveLines(ROTATE_AFTER), label: '右上の小盤を反時計回りに回した盤' }), '右上を反時計回りに回した')}`
    )}${caption([
        '回すと、その小盤の9マスの石が<b>一緒に90度</b>動く',
        `${who(BLACK, '黒')}の2つの石が動いて、1行目に<b>5つ並んだ</b>`,
        '相手の並びを崩すためにも回す'
    ])}</div>`,

    // 勝ちの判定は、回したあと
    win: () => {
        const base = boardOf([0, 1, 2, 3, 4, 20], [13, 14, 15, 26, 27]);
        return `<div class="pic">${panel(
            `${step(view(base, { winLines: [], goal: [0, 1, 2, 3, 4], label: '置いて5つ並んだ盤' }), '置いたとき')}${arrow}${step(view(rotated(base, 0, 'cw'), { label: '左上を回して崩れた盤' }), '回して崩れた')}`
        )}${caption([
            '置いただけで5つ並んでも、<b>回して崩れたら勝ちではない</b>',
            `自分が回した結果、<b>相手の並び</b>ができたら、相手の勝ち`,
            '6つ並んでもよい'
        ])}</div>`;
    },

    // 両方に5つ並んだら引き分け
    both: () => {
        const board = boardOf([0, 1, 2, 3, 4, 20], [30, 31, 32, 33, 34, 13]);
        return `<div class="pic">${panel(view(board, { winLines: fiveLines(board), label: '両方に5つ並んだ盤' }))}${caption([
            `回した結果、${who(BLACK, '黒')}と${who(WHITE, '白')}の<b>両方に5つ並びができたら引き分け</b>`,
            '盤が埋まって誰も並んでいないときも引き分け'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
