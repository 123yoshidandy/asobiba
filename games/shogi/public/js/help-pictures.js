/**
 * 遊び方の図：盤と同じ部品（木の盤・五角形の駒 pieceHtml・動ける升の点 .target・選んだ升 .sel・直前の手 .last・王手 .check）で、盤の一部の場面を描く
 * ui.js の renderHelp の文字列に ${pic('mate')} の形で入れる（docs/help-pictures.md）
 *   場面：annan / mate / ginkin / kei / promote / drop / nifu
 */

import { pieceHtml } from './art.js';
import { SENTE, GOTE, FU, KE, GI, KI, OU, NG } from './rules.js';

const KANJI = { 歩: FU, 桂: KE, 銀: GI, 金: KI, 玉: OU, 全: NG };

// 盤の一部。rows：1段ごとの駒の配列（'' 空き・'金' 先手・'v玉' 後手）。marks：{ dot, cap, sel, last, check, ng, zone } に [x, y] の一覧
function board(rows, { dot = [], cap = [], sel = [], last = [], check = [], ng = [], zone = [], badge = [] } = {}) {
    const has = (list, x, y) => list.some(([px, py]) => px === x && py === y);
    const w = rows[0].length;
    const cells = rows.flatMap((row, y) => row.map((name, x) => {
        const cls = ['cell', has(dot, x, y) || has(cap, x, y) ? 'target' : '', has(cap, x, y) ? 'capture' : '', has(sel, x, y) ? 'sel' : '',
            has(last, x, y) ? 'last' : '', has(check, x, y) ? 'check' : '', has(zone, x, y) ? 'pic-zone' : ''].filter(Boolean).join(' ');
        const gote = name.startsWith('v');
        const piece = name ? pieceHtml(gote ? GOTE : SENTE, KANJI[name.replace('v', '')], { flipped: gote }) : '';
        return `<span class="${cls}">${piece}${has(ng, x, y) ? '<span class="pic-ng">✕</span>' : ''}${badge.filter(([bx, by]) => bx === x && by === y).map(([, , t]) => `<span class="as-move">${t}</span>`).join('')}</span>`;
    })).join('');
    return `<span class="pic-board" style="grid-template-columns: repeat(${w}, var(--cw))" aria-hidden="true">${cells}</span>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const around = (x, y, steps) => steps.map(([dx, dy]) => [x + dx, y + dy]);

const SCENES = {
    // 安南将棋：真後ろの飛の動きになった歩
    annan: () => `<div class="pic">${panel(board([[''], [''], ['歩'], ['飛']], { sel: [[0, 2]], dot: [[0, 0], [0, 1]], badge: [[0, 2, '飛']] }))}${caption([
        '歩の<b>真後ろに飛</b>がある',
        '歩は飛の動きになり、何升でも進める（隅の字が今の動き）'
    ])}</div>`,

    // 詰み：頭金。玉はどこへ逃げても取られ、金も歩に守られて取れない
    mate: () => `<div class="pic">${panel(board([['', 'v玉', ''], ['', '金', ''], ['', '歩', '']], { check: [[1, 0]], last: [[1, 1]] }))}${caption([
        '玉の頭に金（頭金）',
        '逃げ場がなく、金は歩に守られて取れない',
        '→ <b>詰み</b>'
    ])}</div>`,

    // 銀と金の動き（間違えやすい2つ）
    ginkin: () => `<div class="pic">${panel(
        labeled(board([['', '', ''], ['', '銀', ''], ['', '', '']], { sel: [[1, 1]], dot: around(1, 1, [[-1, -1], [0, -1], [1, -1], [-1, 1], [1, 1]]) }), '銀') +
        labeled(board([['', '', ''], ['', '金', ''], ['', '', '']], { sel: [[1, 1]], dot: around(1, 1, [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [0, 1]]) }), '金'))}${caption([
        '<b>銀</b>：前3方向と斜め後ろ',
        '<b>金</b>：前3方向・横・真後ろ'
    ])}</div>`,

    // 桂：前に2升・横に1升の所へ跳ぶ
    kei: () => `<div class="pic">${panel(board([['', '', ''], ['歩', 'v歩', '歩'], ['', '桂', '']], { sel: [[1, 2]], dot: [[0, 0], [2, 0]] }))}${caption([
        '<b>桂</b>は前に2升・横に1升の所へ',
        'ほかの駒を<b>飛び越える</b>'
    ])}</div>`,

    // 成り：相手の陣地（奥の3段）に入ると裏返せる。銀は全（金と同じ動き）に
    promote: () => `<div class="pic">${panel(
        labeled(board([[''], [''], [''], ['銀']], { sel: [[0, 3]], dot: [[0, 2]], zone: [[0, 0], [0, 1], [0, 2]] }), '陣地へ') +
        arrow +
        labeled(board([[''], [''], ['全'], ['']], { last: [[0, 2], [0, 3]], zone: [[0, 0], [0, 1]] }), '成る'))}${caption([
        '相手の陣地（奥の3段、色の付いた所）に入ると<b>成れる</b>',
        '銀は全（金と同じ動き）。成った駒は赤い字'
    ])}</div>`,

    // 持ち駒を打つ：取った駒を、空いた升へ
    drop: () => `<div class="pic">${panel(
        labeled(`<span class="chip sel">${pieceHtml(SENTE, KI)}</span>`, '持ち駒') +
        arrow +
        board([['', 'v玉', ''], ['', '', ''], ['', '', '']], { dot: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]] }))}${caption([
        '取った駒は持ち駒。手番に<b>空いた升</b>へ打てる'
    ])}</div>`,

    // 二歩：成っていない歩がある筋には、歩を打てない
    nifu: () => `<div class="pic">${panel(
        labeled(`<span class="chip sel">${pieceHtml(SENTE, FU)}</span>`, '持ち駒') +
        arrow +
        board([['', '', ''], ['', '', ''], ['', '歩', '']], { dot: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]], ng: [[1, 0], [1, 1]] }))}${caption([
        '<b>二歩</b>：歩のある筋（✕の列）には、歩を打てない'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
