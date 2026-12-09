/**
 * 遊び方の図：盤と同じ部品（art.js の diagram：マス・壁・駒・点・ゴールの帯、置く前の壁 .preview）で、3×3 の小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：move / wall / ng / block / jump / diag
 */

import { diagram, drawWall } from './art.js';

// 3×3 の図。preview：置こうとしている壁 [{ x, y, o, ok }]
function board({ preview = [], ...opts }, note = '') {
    const svg = diagram({ n: 3, ...opts });
    preview.forEach(w => drawWall(svg, w, `preview ${w.ok ? 'ok' : 'ng'}`));
    return `<div class="pic-labeled">${svg.outerHTML}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
}
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const ME = (x, y) => ({ x, y, seat: 0 });
const YOU = (x, y) => ({ x, y, seat: 1 });

const SCENES = {
    // 駒を動かす：上下左右に1マス。壁は越えられない
    move: () => `<div class="pic">${panel(board({ pawns: [ME(1, 1)], walls: [{ x: 0, y: 0, o: 'h' }], targets: [[0, 1], [2, 1], [1, 2]] }, '上は壁'))}${caption([
        '<b>駒を動かす</b>：上下左右に1マス（点の所）',
        '壁は越えられない'
    ])}</div>`,

    // 壁を置く：2マス分の長さを、マスの間の溝に
    wall: () => `<div class="pic">${panel(board({ pawns: [ME(1, 2), YOU(1, 0)], preview: [{ x: 0, y: 0, o: 'h', ok: true }] }, '置く壁'))}${caption([
        '<b>壁を置く</b>：2マス分の長さを溝に',
        '2人なら10枚、4人なら5枚ずつ',
        '動かすか置くか、どちらか1つ'
    ])}</div>`,

    // 重ねる・十字に交差させるのは✕
    ng: () => `<div class="pic">${panel(
        board({ walls: [{ x: 0, y: 0, o: 'h' }], preview: [{ x: 0, y: 0, o: 'v' }] }, '✕ 十字') +
        board({ walls: [{ x: 0, y: 0, o: 'h' }], preview: [{ x: 1, y: 0, o: 'h' }] }, '✕ 重なる'))}${caption([
        'ほかの壁と<b>交差</b>・<b>重なる</b>所には置けない'
    ])}</div>`,

    // ゴールへの道を完全にふさぐ壁は✕（ゴールは上の帯）
    block: () => `<div class="pic">${panel(board({ pawns: [ME(0, 2)], walls: [{ x: 0, y: 1, o: 'h' }], goals: [{ side: 2, seat: 0 }], preview: [{ x: 1, y: 1, o: 'v' }] }, '✕ 閉じこめる'))}${caption([
        'ゴール（上の帯）への道を<b>完全にふさぐ</b>壁は置けない',
        '駒は道をふさがない'
    ])}</div>`,

    // 飛び越す：向かい合ったら相手を飛び越せる
    jump: () => `<div class="pic">${panel(board({ pawns: [ME(1, 2), YOU(1, 1)], targets: [[1, 0], [0, 2], [2, 2]] }))}${caption([
        '向かい合ったら、相手を<b>飛び越せる</b>'
    ])}</div>`,

    // 相手の後ろが壁や盤の端なら、斜めへ
    diag: () => `<div class="pic">${panel(board({ pawns: [ME(1, 2), YOU(1, 1)], walls: [{ x: 0, y: 0, o: 'h' }], targets: [[0, 1], [2, 1], [0, 2], [2, 2]] }, '相手の後ろは壁'))}${caption([
        '相手の後ろが壁や盤の端なら、<b>斜め</b>へ進める'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
