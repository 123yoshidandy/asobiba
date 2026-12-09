/**
 * 遊び方の図：盤と同じ部品（六角形の駒 pieceShape・置ける先の点線 .target・選んだ駒の輪）で、巣の一部の場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：win / place / hive / gate
 */

import { pieceShape, cellCenter, hexPoints, HEX_R, SQRT3 } from './art.js';
import { DIRS } from './rules.js';

const WHITE = 0, BLACK = 1;
const SCALE = 0.62;   // 盤の座標 → 画面の px
const near = (key) => { const [q, r] = key.split(',').map(Number); return DIRS.map(([dq, dr]) => `${q + dq},${r + dr}`); };

// 巣の一部。pieces：{ 'q,r': [種類, 持ち主] }。targets：点線の置ける先。ng：✕ を付けるマス。sel：選んだ駒
function hive({ pieces, targets = [], ng = [], sel = [] }) {
    const keys = [...Object.keys(pieces), ...targets, ...ng];
    const xs = keys.map(k => cellCenter(k).x), ys = keys.map(k => cellCenter(k).y);
    const w2 = HEX_R * SQRT3 / 2 + 3, h2 = HEX_R + 3;
    const x0 = Math.min(...xs) - w2, y0 = Math.min(...ys) - h2;
    const w = Math.max(...xs) - Math.min(...xs) + w2 * 2, h = Math.max(...ys) - Math.min(...ys) + h2 * 2;
    const at = (k) => { const c = cellCenter(k); return `transform="translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})"`; };
    const parts = [
        ...targets.map(k => `<g class="target" ${at(k)}><polygon points="${hexPoints(HEX_R - 3)}"/><circle r="5"/></g>`),
        ...Object.entries(pieces).map(([k, [kind, owner]]) => `<g ${at(k)}>${pieceShape(kind, owner)}${sel.includes(k) ? `<polygon class="pic-sel" points="${hexPoints(HEX_R - 1)}"/>` : ''}</g>`),
        ...ng.map(k => `<g class="pic-ng" ${at(k)}><path d="M-9 -9L9 9M9 -9L-9 9"/></g>`)
    ];
    return `<svg class="pic-hive" viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${Math.round(w * SCALE)}" height="${Math.round(h * SCALE)}" aria-hidden="true">${parts.join('')}</svg>`;
}

const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 勝ち：相手の女王蜂のまわり6方向をふさぐ（どの駒でもよい）
    win: () => `<div class="pic">${panel(hive({ pieces: {
        '0,0': ['Q', BLACK], '1,0': ['A', WHITE], '1,-1': ['G', WHITE], '0,-1': ['S', BLACK], '-1,0': ['B', WHITE], '-1,1': ['A', BLACK], '0,1': ['G', WHITE]
    } }))}${caption([
        '黒の女王蜂のまわり<b>6方向</b>がふさがった',
        '→ 白の勝ち（自分の駒でふさいでもよい）'
    ])}</div>`,

    // 置く：自分の駒に接し、相手の駒に接しないマスへ
    place: () => {
        const pieces = { '-1,0': ['Q', WHITE], '0,0': ['A', WHITE], '1,0': ['G', BLACK], '2,-1': ['S', BLACK] };
        const empty = (k) => !pieces[k];
        const touches = (k, owner) => near(k).some(n => pieces[n]?.[1] === owner);
        const targets = [...new Set(Object.keys(pieces).filter(k => pieces[k][1] === WHITE).flatMap(near))]
            .filter(k => empty(k) && !touches(k, BLACK));
        return `<div class="pic">${panel(hive({ pieces, targets }))}${caption([
            '白が置けるのは点線の所',
            '<b>自分の駒に接し、相手の駒に接しない</b>マス'
        ])}</div>`;
    },

    // ひとつながり：取り除くと巣が2つに分かれる駒は動かせない
    hive: () => `<div class="pic">${panel(hive({ pieces: { '-1,0': ['G', WHITE], '0,0': ['A', WHITE], '1,0': ['Q', BLACK], '2,0': ['S', BLACK] }, ng: ['0,0'] }))}${caption([
        '✕のアリを動かすと、巣が2つに分かれる',
        '→ <b>動かせない</b>'
    ])}</div>`,

    // すき間：両側がふさがったすき間は、滑って通れない
    gate: () => `<div class="pic">${panel(hive({ pieces: {
        '1,0': ['Q', WHITE], '1,-1': ['A', BLACK], '0,1': ['G', BLACK], '-1,1': ['S', WHITE], '-1,0': ['B', BLACK], '0,-1': ['A', WHITE]
    }, ng: ['0,0'], sel: ['1,0'] }))}${caption([
        '女王蜂（金の枠）は、真ん中の空きへ<b>滑って入れない</b>',
        '入口の両側がふさがっているから'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
