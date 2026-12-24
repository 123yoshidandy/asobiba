/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマスの盤・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('jump')} の形で入れる（docs/help-pictures.md）
 *   場面：start / step / jump / multi / must / promote / king / sweep / stuck
 */

import { cellOf, startBoard, legalMoves, capturesFrom, stepsFrom, boardAfter } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 30;   // 図のマスの大きさ（px）
const PAIR = 26;    // 前後を並べる図のマスの大きさ

// 駒の [行, 列] の並びから盤を作る（黒の駒・白の駒・黒の王・白の王）
const boardOf = (first = [], second = [], firstKings = [], secondKings = []) => {
    const board = Array(64).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
    firstKings.forEach(([r, c]) => { board[cellOf(r, c)] = 3; });
    secondKings.forEach(([r, c]) => { board[cellOf(r, c)] = 4; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${pieceSvg(side)}${text}</span>`;
// 駒 from の進める先（Map：マス → 取りか）
const targetsOf = (board, from, side) => new Map(legalMoves(board, side).filter(m => m.from === from).map(m => [m.path[1], m.capture > 0]));
const stepTargets = (board, from) => new Map(stepsFrom(board, from).map(m => [m.to, false]));

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 220, className: 'pic-board', label: '始めの並び' }))}${caption([
        `各16個。${who(1, '黒')}は下から2段目と3段目、${who(2, '白')}は上から2段目と3段目に、すき間なく並べる`,
        'いちばん手前の段は空き。黒が先に動かす'
    ])}</div>`,

    // 動き：前と左右に1マス
    step: () => {
        const board = boardOf([[4, 3]]);
        return `<div class="pic">${panel(view(board, { rows: [2, 5], cols: [1, 5], selected: sq([4, 3]), targets: stepTargets(board, sq([4, 3])), label: '駒の動き' }))}${caption([
            `${who(1, '黒')}は、<b>前（上）と左右</b>の隣の空きマスへ1つ動ける`,
            '後ろと斜めには動けない（白の前は下）'
        ])}</div>`;
    },

    // 取り：隣の相手の駒を飛び越えて、すぐ向こうの空きへ
    jump: () => {
        const before = boardOf([[4, 3]], [[3, 3], [4, 4]]);
        const move = capturesFrom(before, sq([4, 3])).find(m => m.to === sq([2, 3]));
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [1, 5], cols: [1, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([4, 3]), targets: targetsOf(before, sq([4, 3]), 1) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: taken } })}`)}${caption([
            `${who(1, '黒')}が、隣の${who(2, '白')}を飛び越え、すぐ向こうの空きマスに止まる。飛び越えた駒は取る`,
            '前だけでなく、左右（ここでは右の白）へも飛べる。後ろへは飛べない'
        ])}</div>`;
    },

    // 続けて取る：飛べる間は止まれない。向きは変えてよい
    multi: () => {
        const before = boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3]]);
        const move = capturesFrom(before, sq([5, 1]))[0];
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [0, 5], cols: [0, 4], scale: 22 };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([5, 1]), targets: targetsOf(before, sq([5, 1]), 1) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: taken } })}`)}${caption([
            '飛んだあと、同じ駒でさらに飛び越せるなら、続けて飛ぶ。前と左右の中で、向きを変えてもよい',
            'ここでは、前・右・前の順に、3個取れる。取った駒は、飛び越えるたびに盤から消える'
        ])}</div>`;
    },

    // 取る義務：取れるときは、いちばん多く取れる手だけ
    must: () => {
        const board = boardOf([[5, 1], [5, 5]], [[4, 1], [4, 5], [3, 6]]);
        const moves = legalMoves(board, 1);
        const movers = new Set(moves.map(m => m.from));
        return `<div class="pic">${panel(view(board, { rows: [2, 6], cols: [0, 7], scale: 24, movable: movers, targets: targetsOf(board, sq([5, 5]), 1), label: '取る義務' }))}${caption([
            `${who(1, '黒')}の番。左は1個、右は2個取れる。<b>いちばん多く取れる手</b>しか指せない（右の黒だけ動かせる）`,
            '取れる手があるときに、取らずに動くことはできない'
        ])}</div>`;
    },

    // 王に成る
    promote: () => {
        const before = boardOf([[1, 3]]);
        const move = stepsFrom(before, sq([1, 3])).find(m => m.to === sq([0, 3]));
        const { board: after } = boardAfter(before, move);
        const options = { rows: [0, 2], cols: [1, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([1, 3]), targets: stepTargets(before, sq([1, 3])) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: [] } })}`)}${caption([
            `${who(1, '黒')}が、相手側のいちばん奥の段に着くと、<b>王（金の冠）</b>に成る`,
            `${who(2, '白')}は、下のいちばん奥の段に着くと成る`
        ])}</div>`;
    },

    // 王の動きと取り
    king: () => {
        const board = boardOf([], [[3, 4]], [[3, 1]], []);
        return `<div class="pic">${panel(view(board, { rows: [1, 5], cols: [0, 7], scale: 24, selected: sq([3, 1]), targets: targetsOf(board, sq([3, 1]), 1), label: '王の取り' }))}${caption([
            '王は、縦横に何マスでも動ける（後ろにも）。取りは、間が空いていれば離れた駒を飛び越える',
            '飛び越えたあとは、向こうの空きマスの好きな所に止まれる（赤い点）'
        ])}</div>`;
    },

    // 王が、取った駒のあとの空いたマスを通って、続けて取る
    sweep: () => {
        const before = boardOf([], [[4, 2], [3, 4], [2, 3], [5, 2]], [[4, 1]]);
        const move = legalMoves(before, 1).find(m => m.to === sq([6, 2]));
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [2, 6], cols: [0, 4], scale: 22 };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([4, 1]), targets: targetsOf(before, sq([4, 1]), 1) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: taken } })}`)}${caption([
            '王が、右・上・左・下の順に4個取る。最後は、<b>はじめに取った駒のあとの空いたマスを通って</b>、下の白を取る',
            '飛んだ直後に、真後ろへ折り返して取ることはできない'
        ])}</div>`;
    },

    // 動けなくなったら負け
    stuck: () => {
        const board = boardOf([[7, 0], [6, 1], [6, 2], [5, 0]], [[6, 0]]);
        return `<div class="pic">${panel(view(board, { rows: [4, 7], cols: [0, 3], danger: [sq([6, 0])], label: '動けない場面' }))}${caption([
            `${who(2, '白')}の番。前（下）も右もふさがれ、飛び越える先もない`,
            `動けない側が負け（ここでは${who(1, '黒')}の勝ち）。相手の駒を全部取っても勝ち`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
