/**
 * 遊び方の図：盤と同じ部品（紙のマス .cell・行ける先 .target・駒 pieceSvg・神殿の門 templeSvg・動きのカード cardHtml）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：stone / stream / move / swap
 */

import { pieceSvg, templeSvg, cardHtml } from './art.js';

// 5×5 の盤。pieces：{ 'x,y': [席, 師匠か] }。target・last・selected：[x, y] の一覧。門は上下の真ん中
function board({ pieces = {}, target = [], last = [], selected = [] }) {
    const has = (list, x, y) => list.some(([px, py]) => px === x && py === y);
    const cells = [];
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
            const cls = ['cell', has(target, x, y) ? 'pic-target' : '', has(last, x, y) ? 'last' : '', has(selected, x, y) ? 'selected' : ''].filter(Boolean).join(' ');
            const temple = x === 2 && (y === 0 || y === 4) ? `<span class="temple-mark">${templeSvg()}</span>` : '';
            const p = pieces[`${x},${y}`];
            cells.push(`<span class="${cls}">${temple}${p ? `<span class="piece-wrap">${pieceSvg(p[0], p[1])}</span>` : ''}</span>`);
        }
    }
    return `<span class="pic-board" aria-hidden="true">${cells.join('')}</span>`;
}

const card = (id, flip = false) => cardHtml(id, { cls: 'compact', flip });
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const BLUE = 0, RED = 1;

const SCENES = {
    // 石の道：相手の師匠を取る
    stone: () => `<div class="pic">${panel(board({ pieces: { '2,2': [BLUE, false], '3,1': [RED, true], '1,0': [RED, false] }, selected: [[2, 2]], target: [[3, 1]] }))}${caption([
        '<b>石の道</b>：相手の師匠（金の輪の駒）を取る'
    ])}</div>`,

    // 川の道：自分の師匠を相手の神殿の門へ
    stream: () => `<div class="pic">${panel(board({ pieces: { '2,1': [BLUE, true], '0,1': [RED, true], '4,2': [RED, false] }, selected: [[2, 1]], target: [[2, 0]] }))}${caption([
        '<b>川の道</b>：自分の師匠を、相手の<b>神殿の門</b>（上の真ん中）へ入れる'
    ])}</div>`,

    // 動く・取る：カードの図の色の付いたマスへ。ほかの駒は飛び越えてよい
    move: () => `<div class="pic">${panel(labeled(card('crab'), '使うカード') + board({
        pieces: { '2,3': [BLUE, false], '1,3': [BLUE, false], '4,3': [RED, false], '2,4': [BLUE, true] },
        selected: [[2, 3]], target: [[0, 3], [4, 3], [2, 2]]
    }))}${caption([
        'カードの図のとおりに1つ動かす（真ん中の黒が駒）',
        '右の朱の駒は<b>取れる</b>。左の藍の駒は<b>飛び越える</b>'
    ])}</div>`,

    // 入れ替える：使ったカードは相手の向きに回して脇へ。脇のカードが手札に
    swap: () => `<div class="pic">${panel(
        labeled(`<span class="pic-cards">${card('crab')}${card('crane')}<span class="pic-gap"></span>${card('dragon')}</span>`, '手札（蟹を使う）・脇') +
        labeled(`<span class="pic-cards">${card('dragon')}${card('crane')}<span class="pic-gap"></span>${card('crab', true)}</span>`, '手札・脇（蟹は相手の向きに）'), ' pic-col')}${caption([
        '使ったカードは、相手の向きに回して<b>脇</b>へ',
        '脇にあったカードを手札に入れる'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
