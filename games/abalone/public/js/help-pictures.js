/**
 * 遊び方の図：盤と同じ部品（くぼみ・玉・矢印）で、盤の1〜2段だけを切り取った小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：inline / side / push / ng
 */

import { el, addDefs, createMarble, drawArrow, WIDTH, HEIGHT, S, H, R_MARBLE } from './art.js';
import { BLACK, WHITE, DIRS, INDEX, WIN_CAPTURES } from './rules.js';

const B = BLACK, W = WHITE;
const RIGHT = 0, DOWN_RIGHT = 5;

// art.js の cellXY と同じ式（盤の外のマスも描けるように、軸座標から直接求める）
const xy = (q, r) => [WIDTH / 2 + (q + r / 2) * S, HEIGHT / 2 + r * H];
const onBoard = (q, r) => INDEX.has(`${q},${r}`);

// 盤の切り取り。rows：描く段の r、qs：[最小, 最大]、marbles：[q, r, 色]、arrows：[q, r, 向き, 押すか]、out：盤の外に出た玉 [q, r, 色]
function strip({ rows = [0], qs = [-1, 3], marbles = [], arrows = [], out = [] }) {
    addDefs();
    const svg = el('svg', { class: 'board-svg', 'aria-hidden': 'true' });
    const pad = S * 0.55;
    const points = [];
    for (const r of rows) for (let q = qs[0]; q <= qs[1]; q++) points.push([q, r]);
    const xs = points.map(([q, r]) => xy(q, r)[0]);
    const ys = points.map(([q, r]) => xy(q, r)[1]);
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
    const w = Math.max(...xs) - Math.min(...xs) + pad * 2, h = Math.max(...ys) - Math.min(...ys) + pad * 2;
    svg.setAttribute('viewBox', `${x0} ${y0} ${w} ${h}`);
    svg.setAttribute('width', String(Math.round(w * 0.72)));
    svg.setAttribute('height', String(Math.round(h * 0.72)));
    el('rect', { class: 'plate-top', x: x0, y: y0, width: w, height: h, rx: 10 }, svg);
    for (const [q, r] of points) {
        const [x, y] = xy(q, r);
        if (onBoard(q, r)) el('circle', { class: 'pit', cx: x, cy: y, r: R_MARBLE - 1 }, svg);
        else el('circle', { class: 'pic-off', cx: x, cy: y, r: R_MARBLE - 1 }, svg);
    }
    for (const [q, r, color] of marbles) {
        const g = createMarble(color, svg);
        g.setAttribute('transform', `translate(${xy(q, r).join(' ')})`);
    }
    for (const [q, r, color] of out) {
        const g = createMarble(color, svg);
        g.setAttribute('transform', `translate(${xy(q, r).join(' ')})`);
        g.setAttribute('opacity', '0.45');
    }
    for (const [q, r, d, push] of arrows) {
        const [x, y] = xy(q, r);
        const [dq, dr] = DIRS[d];
        const [nx, ny] = xy(q + dq, r + dr);
        drawArrow(svg, (x + nx) / 2, (y + ny) / 2, d, push);
    }
    return svg.outerHTML;
}

const before = (body, note) => `<div class="pic-labeled"><span class="pic-note">${note}</span>${body}</div>`;
const panel = (body) => `<div class="pic-panel pic-col">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="押せない">✕</span>';

const SCENES = {
    // 列の向きに動かす：先頭の前が空いていれば、3個そろって1マス進む
    inline: () => `<div class="pic">${panel(
        before(strip({ marbles: [[-1, 0, B], [0, 0, B], [1, 0, B]], arrows: [[1, 0, RIGHT, false]] }), '前') +
        before(strip({ marbles: [[0, 0, B], [1, 0, B], [2, 0, B]] }), '後'))}${caption([
        '一列の3個を、<b>列の向き</b>に1マス',
        '先頭の前が空いていれば進める'
    ])}</div>`,

    // 列の横に動かす：動く先がすべて空きのときだけ
    side: () => `<div class="pic">${panel(
        before(strip({ rows: [0, 1], qs: [-1, 2], marbles: [[0, 0, B], [1, 0, B]], arrows: [[0, 0, DOWN_RIGHT, false], [1, 0, DOWN_RIGHT, false]] }), '前') +
        before(strip({ rows: [0, 1], qs: [-1, 2], marbles: [[0, 1, B], [1, 1, B]] }), '後'))}${caption([
        '<b>横</b>にそろって1マス（平行移動）',
        '動く先がすべて空いているときだけ',
        '横に動かして押すことはできない'
    ])}</div>`,

    // 押し出し：3対2なら押せる。盤の外に出た玉は、押し出した数に入る
    push: () => `<div class="pic">${panel(
        before(strip({ qs: [0, 5], marbles: [[0, 0, B], [1, 0, B], [2, 0, B], [3, 0, W], [4, 0, W]], arrows: [[2, 0, RIGHT, true]] }), '前') +
        before(strip({ qs: [0, 5], marbles: [[1, 0, B], [2, 0, B], [3, 0, B], [4, 0, W]], out: [[5, 0, W]] }), '後（右端は盤の外）'))}${caption([
        '黒3個 対 白2個 → <b>押せる</b>',
        `盤の外に出た白は、押し出した数に（${WIN_CAPTURES}個で勝ち）`
    ])}</div>`,

    // 押せない：同じ数、または相手の後ろに自分の玉
    ng: () => `<div class="pic">${panel(
        before(`<div class="pic-row">${strip({ qs: [-1, 3], marbles: [[0, 0, B], [1, 0, B], [2, 0, W], [3, 0, W]] })}${NG}</div>`, '2対2') +
        before(`<div class="pic-row">${strip({ qs: [-1, 3], marbles: [[-1, 0, B], [0, 0, B], [1, 0, B], [2, 0, W], [3, 0, B]] })}${NG}</div>`, '白の後ろに黒'))}${caption([
        '同じ数か、相手のほうが多いと押せない',
        '相手の玉のすぐ後ろに自分の玉があっても押せない'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
