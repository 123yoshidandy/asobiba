/**
 * 遊び方の図：盤と同じ部品（board-svg.js の格子・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先・王手は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('start')} の形で入れる（docs/help-pictures.md）
 *   場面：start / king / flying / elephant / horse / rook / cannon / pawn / jieqi / check
 */

import { RED, BLACK, KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN, CELLS, cellOf, piece, startBoard, pseudoMovesFrom, legalMovesFrom, inCheck, kingSquare } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 21;   // 図の交点の間隔（px）

// [種類, 側, 行, 列] の並びから盤を作る
const boardOf = (list) => {
    const board = Array(CELLS).fill(0);
    list.forEach(([type, side, r, c]) => { board[cellOf(r, c)] = piece(type, side); });
    return board;
};
const sq = (r, c) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (p, text) => `<span class="pic-who">${pieceSvg(p)}${text}</span>`;
// from の駒の動ける先（Map：マス → 取るか）。王手のことは見ない（図の盤に将がないものもある）
const targetsOf = (board, from) => new Map(pseudoMovesFrom(board, from, []).map(to => [to, Boolean(board[to])]));
// 王手を外せない手を除いた動ける先（将が盤にある図用）
const legalTargets = (board, from) => new Map(legalMovesFrom(board, from).map(m => [m.to, Boolean(m.capture)]));

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 210, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(piece(KING, RED), '赤')}は下、${who(piece(KING, BLACK), '黒')}は上から。赤が先手`,
        '駒は線の<b>交点</b>に置く',
        '真ん中の帯が<b>河</b>。両陣の3×3の枠が<b>九宮</b>'
    ])}</div>`,

    // 将と仕：九宮の中だけ
    king: () => {
        const kingBoard = boardOf([[KING, RED, 9, 4]]);
        const advBoard = boardOf([[ADVISOR, RED, 8, 4]]);
        const options = { rows: [7, 9], cols: [2, 6] };
        return `<div class="pic">${panel(`${view(kingBoard, { ...options, targets: targetsOf(kingBoard, sq(9, 4)), label: '将の動き' })}${view(advBoard, { ...options, targets: targetsOf(advBoard, sq(8, 4)), label: '仕の動き' })}`)}${caption([
            `${who(piece(KING, RED), '将')}は九宮の中を、<b>縦横に1マス</b>`,
            `${who(piece(ADVISOR, RED), '仕')}は九宮の中を、<b>斜めに1マス</b>`,
            'どちらも九宮から出られない'
        ])}</div>`;
    },

    // 将の向き合い：間に駒がないと、指せない
    flying: () => {
        const board = boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 4], [ROOK, RED, 5, 4]]);
        return `<div class="pic">${panel(view(board, { cols: [2, 6], river: false, targets: legalTargets(board, sq(5, 4)), label: '将の向き合い' }))}${caption([
            '2つの将が、間に駒がないまま<b>同じ筋で向き合う</b>手は指せない',
            `間の${who(piece(ROOK, RED), '車')}は、筋から外れる横には動けない（動けるのは縦だけ）`
        ])}</div>`;
    },

    // 相：田の字。目が塞がる・河を渡れない
    elephant: () => {
        const blocked = boardOf([[ELEPHANT, RED, 7, 2], [PAWN, RED, 6, 3]]);
        const river = boardOf([[ELEPHANT, RED, 5, 2]]);
        return `<div class="pic">${panel(`${view(blocked, { rows: [5, 9], cols: [0, 4], river: false, targets: targetsOf(blocked, sq(7, 2)), cross: [sq(6, 3)], label: '象の目が塞がれた相' })}${view(river, { rows: [3, 9], cols: [0, 4], river: false, targets: targetsOf(river, sq(5, 2)), label: '河を渡れない相' })}`)}${caption([
            `${who(piece(ELEPHANT, RED), '相')}は斜めに2マス。間の点（×）に駒があると、その向きには動けない`,
            '河を渡る先（上の2か所）へは行けない'
        ])}</div>`;
    },

    // 馬：日の字。足が塞がると動けない
    horse: () => {
        const free = boardOf([[HORSE, RED, 6, 3]]);
        const blocked = boardOf([[HORSE, RED, 6, 3], [PAWN, RED, 5, 3]]);
        const options = { rows: [4, 8], cols: [1, 5], river: false };
        return `<div class="pic">${panel(`${view(free, { ...options, targets: targetsOf(free, sq(6, 3)), label: '馬の動き' })}${view(blocked, { ...options, targets: targetsOf(blocked, sq(6, 3)), cross: [sq(5, 3)], label: '足が塞がれた馬' })}`)}${caption([
            `${who(piece(HORSE, RED), '馬')}は縦横に1マス、そこから斜めに1マス（日の字）`,
            '最初の1マス（馬の足）に駒があると、その向きの2か所へは動けない（右の×）'
        ])}</div>`;
    },

    // 車：まっすぐ何マスでも
    rook: () => {
        const board = boardOf([[ROOK, RED, 6, 2], [PAWN, RED, 3, 2], [HORSE, BLACK, 6, 6]]);
        return `<div class="pic">${panel(view(board, { rows: [3, 8], targets: targetsOf(board, sq(6, 2)), river: false, label: '車の動き' }))}${caption([
            `${who(piece(ROOK, RED), '車')}は縦横に、駒に当たるまで何マスでも`,
            '相手の駒に当たったら取れる（赤い輪）。味方の駒は飛び越せず、その手前まで'
        ])}</div>`;
    },

    // 炮：取るときだけ、間にちょうど1つ挟む
    cannon: () => {
        const jump = boardOf([[CANNON, RED, 6, 1], [PAWN, RED, 6, 4], [HORSE, BLACK, 6, 7]]);
        const bare = boardOf([[CANNON, RED, 6, 1], [HORSE, BLACK, 6, 7]]);
        const options = { rows: [5, 7], river: false };
        return `<div class="pic"><div class="pic-stack">${panel(view(jump, { ...options, targets: targetsOf(jump, sq(6, 1)), label: '間に1つ挟んで取る炮' }))}${panel(view(bare, { ...options, targets: targetsOf(bare, sq(6, 1)), label: '間に何もない炮' }))}</div>${caption([
            `${who(piece(CANNON, RED), '炮')}の動きは車と同じ。<b>取るときだけ</b>、間にちょうど1つ駒を挟んで飛び越す`,
            '上：間に味方の兵があるので、黒の馬が取れる（赤い輪）',
            '下：間に何もないと、取れない（動くだけ）'
        ])}</div>`;
    },

    // 兵：前に1マス。河を渡ると横にも
    pawn: () => {
        const before = boardOf([[PAWN, RED, 6, 4]]);
        const after = boardOf([[PAWN, RED, 4, 4]]);
        const options = { rows: [3, 7], cols: [2, 6], river: false };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, sq(6, 4)), label: '河を渡る前の兵' })}${view(after, { ...options, targets: targetsOf(after, sq(4, 4)), label: '河を渡った兵' })}`)}${caption([
            `${who(piece(PAWN, RED), '兵')}は<b>前に1マス</b>だけ（左）`,
            '河を渡ったら、<b>横にも1マス</b>動ける（右）。後ろには戻れない'
        ])}</div>`;
    },

    // 伏せ駒：裏の駒は場所の駒として動き、動くと表になる
    jieqi: () => {
        const before = boardOf([[CANNON, RED, 7, 1]]);
        const after = boardOf([[HORSE, RED, 4, 1]]);
        const options = { rows: [3, 8], cols: [0, 4], river: false };
        return `<div class="pic">${panel(`${view(before, { ...options, hidden: [sq(7, 1)], targets: targetsOf(before, sq(7, 1)), label: '炮の場所の伏せ駒' })}${arrow}${view(after, { ...options, last: { from: sq(7, 1), to: sq(4, 1) }, label: '動いて表になった駒' })}`)}${caption([
            '炮の場所の裏の駒は、<b>炮のように</b>動く（左）',
            `動くと表になる。中身が${who(piece(HORSE, RED), '馬')}なら、次からは馬として動く（右）`
        ])}</div>`;
    },

    // 王手：将が狙われている。逃げる・取る・塞ぐ
    check: () => {
        const checked = boardOf([[KING, BLACK, 0, 4], [ROOK, RED, 4, 4], [KING, RED, 9, 3]]);
        const escaped = boardOf([[KING, BLACK, 0, 3], [ROOK, RED, 4, 4], [KING, RED, 9, 3]]);
        const options = { rows: [0, 5], cols: [2, 6], river: false };
        return `<div class="pic">${panel(`${view(checked, { ...options, check: inCheck(checked, BLACK) ? kingSquare(checked, BLACK) : -1, label: '王手をかけられた将' })}${arrow}${view(escaped, { ...options, last: { from: sq(0, 4), to: sq(0, 3) }, label: '王手を外した将' })}`)}${caption([
            `${who(piece(ROOK, RED), '赤の車')}が、黒の将を狙っている（<b>王手</b>。将が赤く光る）`,
            '将を逃がす・狙う駒を取る・間に駒を置いて塞ぐ、のどれかで外す',
            '外せなければ<b>詰み</b>'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
