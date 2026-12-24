/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：start / loops / step / capture / corner / own / win
 */

import { N, cellOf, destinationsFrom, captureTargets, stepTargets, captureRoute, boardAfter, startBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 26;   // 図のマスの大きさ（1マスあたりの px）
const PAIR = 21;    // 前後を並べる図のマスの大きさ（6×6を2つ並べて、スマホの幅に収める）

// 駒の [行, 列] の並びから盤を作る
const boardOf = (first = [], second = []) => {
    const board = Array(N * N).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${pieceSvg(side)}${text}</span>`;
// from の駒の動き先（Map：マス → 取れる駒の数）。stepOnly なら1マスの動きだけ
const captureMap = (board, from) => new Map(captureTargets(board, from).map(to => [to, 1]));
const targetsOf = (board, from, stepOnly = false) => new Map((stepOnly ? stepTargets(board, from) : destinationsFrom(board, from)).map(to => [to, board[to] ? 1 : 0]));
// 手を動かした後の盤と、取れた駒
const played = (board, from, to) => {
    const { board: after, taken } = boardAfter(board, from, to);
    return { after, taken };
};

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 216, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(1, '黒')}は下の2段に、${who(2, '白')}は上の2段に、12個ずつ`,
        '黒（先手）が先に動かす',
        '盤の上の線は、駒が滑る2本のループ'
    ])}</div>`,

    // ループ：2本の輪
    loops: () => `<div class="pic">${panel(boardSvg({ width: 216, className: 'pic-board', label: 'ループ' }))}${caption([
        '盤の線は、四隅の円弧でつながって<b>輪（ループ）</b>になる',
        '<b>赤い実線</b>が内側の輪（外から2本目の線）、<b>青い破線</b>が外側の輪（外から3本目の線）',
        '四隅のマスは、どちらの輪にも載らない'
    ])}</div>`,

    // ふつうの動き：隣の空きマスへ1マス
    step: () => {
        const board = boardOf([[3, 3], [3, 4]], [[0, 0]]);
        const from = sq([3, 3]);
        return `<div class="pic">${panel(view(board, { targets: targetsOf(board, from, true), selected: from, loops: false, label: '1マスの動き' }))}${caption([
            '駒は、縦・横・斜めに隣り合う<b>空きマスへ1マス</b>動ける',
            '点がついたマスが、動ける先',
            'ほかの駒のいるマスへは、1マスでは動けない'
        ])}</div>`;
    },

    // 取る：ループに沿って滑り、隅の円弧を回って、最初にぶつかった相手の駒を取る
    capture: () => {
        const before = boardOf([[1, 2]], [[3, 4]]);
        const from = sq([1, 2]);
        const to = sq([3, 4]);
        const route = captureRoute(before, from, to);
        const { after, taken } = played(before, from, to);
        const options = { scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: captureMap(before, from), selected: from, route, label: '取る前' })}${arrow}${view(after, { ...options, last: { from, to, captured: taken }, label: '取った後' })}`)}${caption([
            `駒は、いるマスを通るループに沿って<b>空きマスを滑り</b>、<b>隅の円弧を回って</b>、最初にぶつかった${who(2, '相手の駒')}を<b>取る</b>`,
            '金の点が通ったマス。上の線を右へ進み、右上の円弧を曲がって、縦の線を下りて取る',
            'ループの上を滑るのは、取るときだけ'
        ])}</div>`;
    },

    // 円弧：通らずに当たる駒は取れない。円弧を回れば、同じ駒が取れる
    corner: () => {
        const blocked = boardOf([[4, 1], [4, 0], [4, 2]], [[1, 1]]);
        const open = boardOf([[4, 1], [4, 0]], [[1, 1]]);
        const from = sq([4, 1]);
        const route = captureRoute(open, from, sq([1, 1]));
        const options = { scale: PAIR };
        return `<div class="pic">${panel(`${view(blocked, { ...options, selected: from, targets: captureMap(blocked, from), label: 'まっすぐの駒は取れない' })}${arrow}${view(open, { ...options, selected: from, targets: captureMap(open, from), route, label: '円弧を回れば取れる' })}`)}${caption([
            '<b>円弧を通らずに当たる駒は取れない</b>（左：まっすぐ上の相手は取れない）',
            '右：横の駒がどくと、右へ進んで円弧をいくつも回り、同じ相手を取れる'
        ])}</div>`;
    },

    // 自分の駒：ぶつかると、その向きには進めない
    own: () => {
        const own = [[1, 2], [1, 1], [0, 2], [2, 2]];
        const closed = boardOf([...own, [1, 3]], [[3, 4]]);
        const open = boardOf(own, [[3, 4]]);
        const from = sq([1, 2]);
        const options = { scale: PAIR };
        return `<div class="pic">${panel(`${view(closed, { ...options, selected: from, targets: captureMap(closed, from), label: '自分の駒でふさがる' })}${arrow}${view(open, { ...options, selected: from, targets: captureMap(open, from), route: captureRoute(open, from, sq([3, 4])), label: 'ふさいでいた駒がどくと取れる' })}`)}${caption([
            `${who(1, '自分の駒')}にぶつかると、その向きには進めない`,
            '左：上下左右を自分の駒にふさがれて、取れない',
            '右：右の駒がどくと、右へ滑って円弧を回り、相手の駒を取れる'
        ])}</div>`;
    },

    // 勝ち：相手の駒をすべて取る
    win: () => {
        const before = boardOf([[1, 2]], [[3, 4]]);
        const from = sq([1, 2]);
        const to = sq([3, 4]);
        const route = captureRoute(before, from, to);
        const { after, taken } = played(before, from, to);
        const options = { scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: captureMap(before, from), selected: from, route, label: '最後の1個' })}${arrow}${view(after, { ...options, last: { from, to, captured: taken }, label: '全部取った後' })}`)}${caption([
            `${who(2, '相手の駒')}を<b>すべて取った</b>側の勝ち`,
            '同じ局面が3回出たとき、300手に達したときは引き分け'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
