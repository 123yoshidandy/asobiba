/**
 * 遊び方の図：盤と同じ氷（iceTile）・ペンギン（penguinUse）・印（dest-ring・ng・hole）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：tiles / setup / dirs / take / stuck / island
 * ペンギンと魚の symbol は、ページの #symbols（ui.js が入れる）を使う
 */

import { iceTile, penguinUse, hexPoints, fishIcon, HEX_W, HEX_H, PLAYER_COLORS } from './art.js';
import { PENGUINS_PER_PLAYER, FISH_COUNTS } from './game.js';

const RED = 0, BLUE = 1;
const DX = HEX_W / 2;           // 盤の x の1目盛り（隣の氷は2目盛り）
const DY = HEX_H * 0.75;        // 盤の y の1目盛り
const PAD = HEX_H / 2 + 2;

const ARROW_HEAD = '<marker id="pic-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10z" fill="#ffd25e"/></marker>';

// 氷の並び（cells：{ x, y, fish, hole, pen, mark }。x・y は盤と同じ目盛り：横の隣は x±2、斜めの隣は x±1・y±1）
// mark：'ok' は金の縁（行ける・置ける）、'ng' は✕、'from' は薄い金の面（動いたペンギンの出発点）
// arrows：[[x1, y1, x2, y2]] 金の矢印。scale：1目盛りの表示の倍率
function field(cells, { arrows = [], scale = 0.8 } = {}) {
    const xs = cells.map(c => c.x * DX), ys = cells.map(c => c.y * DY);
    const minX = Math.min(...xs) - PAD, maxX = Math.max(...xs) + PAD;
    const minY = Math.min(...ys) - PAD - 6, maxY = Math.max(...ys) + PAD;
    const w = maxX - minX, h = maxY - minY;
    const body = cells.map(c => {
        const t = `translate(${(c.x * DX).toFixed(1)} ${(c.y * DY).toFixed(1)})`;
        if (c.hole) return `<g transform="${t}"><polygon class="hole" points="${hexPoints(0.93)}"/></g>`;
        const mark = c.mark === 'ok' ? `<polygon class="dest-ring" points="${hexPoints(0.8)}"/>`
            : c.mark === 'ng' ? '<path class="ng" d="M-6 -6l12 12M6 -6l-12 12"/>'
            : c.mark === 'from' ? `<polygon class="pic-from" points="${hexPoints(0.8)}"/>` : '';
        const pen = c.pen === undefined ? '' : `<g style="color:${PLAYER_COLORS[c.pen]}" transform="translate(0 6)">${penguinUse(0.8)}</g>`;
        return `<g transform="${t}">${iceTile(c.fish ?? 1)}${mark}${pen}</g>`;
    }).join('');
    const lines = arrows.map(([x1, y1, x2, y2]) => `<line class="pic-move" x1="${x1 * DX}" y1="${y1 * DY}" x2="${x2 * DX}" y2="${y2 * DY}" marker-end="url(#pic-head)"/>`).join('');
    return `<svg class="pic-field" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" aria-hidden="true"><defs>${ARROW_HEAD}</defs>${body}${lines}</svg>`;
}

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const fish = (n) => `<span class="pic-fish">${Array.from({ length: n }, fishIcon).join('')}</span>`;

const SCENES = {
    // 氷は3種類。魚の数がそのまま点
    tiles: () => `<div class="pic">${[1, 2, 3].map(n => panel(field([{ x: 0, y: 0, fish: n }], { scale: 0.9 }), `${n}点 ×${FISH_COUNTS[n]}枚`)).join('')}</div>`,

    // はじめ：魚1匹の氷だけに置ける
    setup: () => `<div class="pic">${panel(field([
        { x: 0, y: 0, fish: 1, pen: RED }, { x: 2, y: 0, fish: 2, mark: 'ng' }, { x: 4, y: 0, fish: 1, mark: 'ok' },
        { x: 1, y: 1, fish: 3, mark: 'ng' }, { x: 3, y: 1, fish: 1, mark: 'ok' }
    ]))}${caption([
        '魚1匹の氷（金の縁）に置く',
        '2匹・3匹の氷（✕）には置けない',
        `2人${PENGUINS_PER_PLAYER[2]}羽・3人${PENGUINS_PER_PLAYER[3]}羽・4人${PENGUINS_PER_PLAYER[4]}羽`
    ])}</div>`,

    // 6方向へまっすぐ
    dirs: () => {
        const cells = [{ x: 0, y: 0, fish: 2, pen: RED }];
        const arrows = [];
        [[2, 0], [1, 1], [-1, 1], [-2, 0], [-1, -1], [1, -1]].forEach(([dx, dy]) => {
            cells.push({ x: dx, y: dy, fish: 1 }, { x: dx * 2, y: dy * 2, fish: 1 });
            arrows.push([dx * 0.55, dy * 0.55, dx * 1.75, dy * 1.75]);
        });
        return `<div class="pic">${panel(field(cells, { arrows, scale: 0.62 }))}${caption(['6方向のどれか1つへ', 'まっすぐ何マスでも進める', '途中で曲がれない'])}</div>`;
    },

    // 動いたら、出発した氷を取る（前 → 後）
    take: () => `<div class="pic pic-stack"><div class="pic-row">${panel(field([
        { x: 0, y: 0, fish: 3, pen: RED, mark: 'from' }, { x: 2, y: 0, fish: 1 }, { x: 4, y: 0, fish: 2, mark: 'ok' }
    ], { arrows: [[0.6, 0, 3.4, 0]], scale: 0.7 }), '前')}${arrow}${panel(field([
        { x: 0, y: 0, hole: true }, { x: 2, y: 0, fish: 1 }, { x: 4, y: 0, fish: 2, pen: RED }
    ], { scale: 0.7 }), '後')}</div>${caption([`出発した氷を取る → ${fish(3)} <b>+3点</b>`, '氷のあった所は穴になる'])}</div>`,

    // 動けないペンギン：まわりが穴とペンギンだけ
    stuck: () => `<div class="pic">${panel(field([
        { x: 0, y: 0, fish: 2, pen: RED },
        { x: 2, y: 0, hole: true }, { x: 1, y: 1, hole: true }, { x: -1, y: 1, hole: true },
        { x: -2, y: 0, fish: 1, pen: BLUE }, { x: -1, y: -1, hole: true }, { x: 1, y: -1, hole: true }
    ], { scale: 0.62 }))}${caption(['まわりが穴とペンギンだけ', '→ このペンギンは動けない', 'どれも動けない人は抜ける。足もとの氷も取れる'])}</div>`,

    // 島：ほかのペンギンがいない島は、ゆっくり全部取れる
    island: () => `<div class="pic">${panel(field([
        { x: 0, y: 0, fish: 3, pen: BLUE }, { x: 2, y: 0, fish: 2 }, { x: 1, y: 1, fish: 3 }, { x: 3, y: 1, fish: 1 },
        { x: 4, y: 0, hole: true }, { x: 5, y: 1, hole: true }, { x: 3, y: -1, hole: true }, { x: 2, y: 2, hole: true }, { x: 0, y: 2, hole: true },
        { x: -1, y: 1, hole: true }, { x: -2, y: 0, hole: true }, { x: -1, y: -1, hole: true }, { x: 1, y: -1, hole: true }, { x: 4, y: 2, hole: true }
    ], { scale: 0.55 }))}${caption(['穴で囲まれた島に、青だけ', `→ 島の魚 9匹 ${fish(1)} は青のもの`])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
