/**
 * 和菓子の絵（SVG と HTML）。6種類と金平糖、特別な和菓子の目印は、すべてここで描く
 * 絵は symbol としてページに一度だけ入れ、use で使い回す
 * 色だけで見分けないよう、どの和菓子も形と模様がちがう
 *   桜餅：葉を巻いた横長の山と白い粒／大福：まるい餅と赤いいちごの切り口／団子：串に3つ縦に並ぶ
 *   羊羹：厚みのある板と光る筋／どら焼き：2枚の皮のあいだのあん／きんつば：格子のある四角
 * 特別な和菓子は、矢印（ライン）・点線の輪とばくはつの印（花火）・とげのある玉（金平糖）の形でも分かる
 */

import { KIND_NAMES, KIND_STAR, SPECIAL, SPECIAL_NAMES } from './game.js';

const INK = '#3b2a2a';

// とげのある玉の外形（金平糖）
function spikyPath(points = 9, outer = 14, inner = 9.6, cx = 16, cy = 16) {
    const out = [];
    for (let i = 0; i < points * 2; i++) {
        const radius = i % 2 === 0 ? outer : inner;
        const angle = (Math.PI * i) / points - Math.PI / 2;
        out.push(`${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`);
    }
    return `M${out.join('L')}z`;
}

// 種類ごとの絵（viewBox 0 0 32 32。輪郭は INK）
const ICONS = [
    // 0 桜餅
    '<path d="M4 23C3 13 8 7 16 7s13 6 12 16c-2 3-7 5-12 5S6 26 4 23z" fill="#f6a9c3"/>'
    + '<path d="M2.5 21c3.5 8 9.5 10.5 13.5 10.5S26 29 29.5 21c-4.5 2.2-9.5 2.6-13.5 2.6S7 23.2 2.5 21z" fill="#4f9a55"/>'
    + '<path d="M16 24.5v6" fill="none" stroke="#2f6b39"/>'
    + '<g fill="none" stroke="#fff" stroke-width="1.8"><path d="M10 14l2.2 2.2M16 11.5l1 3M22 14l-2.2 2.2"/></g>',
    // 1 大福
    '<path d="M3.5 21C3.5 12 8.5 6.5 16 6.5S28.5 12 28.5 21c0 4.5-5.5 7-12.5 7S3.5 25.5 3.5 21z" fill="#fffaf0"/>'
    + '<path d="M16 11c4.5 0 6.5 3.5 5.5 7s-4 4.5-5.5 4.5-4.5-1-5.5-4.5S11.5 11 16 11z" fill="#e0405a" stroke-width="1.2"/>'
    + '<g fill="#ffe3a0" stroke="none"><circle cx="14" cy="15" r=".9"/><circle cx="18" cy="15" r=".9"/><circle cx="16" cy="18.5" r=".9"/></g>',
    // 2 団子
    '<path d="M16 1.5v29" fill="none" stroke="#b58a52" stroke-width="2.4"/>'
    + '<circle cx="16" cy="7.5" r="5.6" fill="#f4a6c0"/><circle cx="16" cy="16" r="5.6" fill="#fffaf0"/><circle cx="16" cy="24.5" r="5.6" fill="#8fcf7a"/>'
    + '<g fill="none" stroke="#fff" stroke-width="1.4"><path d="M13 6c.8-1.2 1.8-1.7 3-1.8"/></g>',
    // 3 羊羹
    '<path d="M3 13h22v14H3z" fill="#5b2c4a"/><path d="M5.5 7h23.5l-4 6H3z" fill="#8a4d70"/><path d="M25 13l4-6v14l-4 6z" fill="#43203a"/>'
    + '<path d="M6 17.5h13M6 21h8" fill="none" stroke="#c18aa8" stroke-width="1.3"/>',
    // 4 どら焼き
    '<path d="M3.5 19h25c0 5.5-5.5 9-12.5 9S3.5 24.5 3.5 19z" fill="#c4772f"/>'
    + '<rect x="4.5" y="16.2" width="23" height="4.2" rx="2.1" fill="#5b2a2a"/>'
    + '<path d="M3.5 16.5C3.5 10 8.5 5.5 16 5.5s12.5 4.5 12.5 11z" fill="#d8893a"/>'
    + '<circle cx="16" cy="11" r="2.8" fill="none" stroke="#9a5418" stroke-width="1.2"/>',
    // 5 きんつば
    '<rect x="4.5" y="4.5" width="23" height="23" rx="2.5" fill="#e8b93e"/>'
    + '<path d="M12.2 4.5v23M19.8 4.5v23M4.5 12.2h23M4.5 19.8h23" fill="none" stroke="#a97c16" stroke-width="1.3"/>'
    + '<path d="M6.5 6.5h4M6.5 6.5v4" fill="none" stroke="#fff3bf" stroke-width="1.3"/>',
    // 6 金平糖
    `<path d="${spikyPath()}" fill="url(#konpeito-grad)"/><circle cx="16" cy="16" r="3.6" fill="#fff" stroke="none" opacity=".85"/>`
];

// 特別な和菓子の目印（和菓子の上に重ねる。矢印は赤い線に白い縁）
const MARKS = {
    [SPECIAL.ROW]: '<path d="M2.5 16h27M6 12.2 2 16l4 3.8M26 12.2l4 3.8-4 3.8" fill="none" stroke="#fff" stroke-width="5"/><path d="M2.5 16h27M6 12.2 2 16l4 3.8M26 12.2l4 3.8-4 3.8" fill="none" stroke="#e2342a" stroke-width="2.2"/>',
    [SPECIAL.COL]: '<path d="M16 2.5v27M12.2 6 16 2l3.8 4M12.2 26l3.8 4 3.8-4" fill="none" stroke="#fff" stroke-width="5"/><path d="M16 2.5v27M12.2 6 16 2l3.8 4M12.2 26l3.8 4 3.8-4" fill="none" stroke="#e2342a" stroke-width="2.2"/>',
    [SPECIAL.BOMB]: '<circle cx="16" cy="16" r="13.5" fill="none" stroke="#fff" stroke-width="4.6" stroke-dasharray="4 3"/><circle cx="16" cy="16" r="13.5" fill="none" stroke="#e2342a" stroke-width="2.2" stroke-dasharray="4 3"/>'
        + `<path d="${spikyPath(6, 5.8, 2.6, 16, 16)}" fill="#e2342a" stroke="#fff" stroke-width="1.1"/>`
};

export const kindName = (kind, special = SPECIAL.NONE) => (kind === KIND_STAR ? SPECIAL_NAMES[SPECIAL.STAR] : `${KIND_NAMES[kind]}${special ? `（${SPECIAL_NAMES[special]}）` : ''}`);

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>`
    + '<linearGradient id="konpeito-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd1e3"/><stop offset=".35" stop-color="#fff3b0"/><stop offset=".7" stop-color="#bfe8c8"/><stop offset="1" stop-color="#bcd9ff"/></linearGradient></defs>'
    + ICONS.map((icon, kind) => `<symbol id="kind-${kind}" viewBox="0 0 32 32"><g stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${icon}</g></symbol>`).join('')
    + Object.entries(MARKS).map(([special, mark]) => `<symbol id="mark-${special}" viewBox="0 0 32 32"><g stroke-linejoin="round" stroke-linecap="round">${mark}</g></symbol>`).join('')
    + '</svg>';

// 和菓子と、特別な和菓子の目印
export const pieceSvg = (kind, special = SPECIAL.NONE) => `<svg class="kind" viewBox="0 0 32 32" aria-hidden="true"><use href="#kind-${kind}"/></svg>`
    + (special && special !== SPECIAL.STAR ? `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><use href="#mark-${special}"/></svg>` : '');

// 盤の上の和菓子（位置は ui.js が transform で決める）
export function createTileElement(cell) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tile';
    el.dataset.cell = String(cell);
    el.innerHTML = '<span class="tile-in"><span class="tile-face"></span></span>';
    return el;
}

// 和菓子を入れ替える（kind が負なら空き）
export function setTilePiece(el, kind, special = SPECIAL.NONE) {
    const key = `${kind}:${special}`;
    if (el.dataset.piece === key) return;
    el.dataset.piece = key;
    el.dataset.kind = String(kind);
    el.dataset.special = String(special);
    el.classList.toggle('special', special !== SPECIAL.NONE);
    if (kind < 0) {
        el.removeAttribute('aria-label');
        el.querySelector('.tile-face').innerHTML = '';
        return;
    }
    el.setAttribute('aria-label', kindName(kind, special));
    el.querySelector('.tile-face').innerHTML = pieceSvg(kind, special);
}

// 置いて見せるだけの和菓子（タイトルの絵・遊び方の図）
export const tileHtml = (kind, special = SPECIAL.NONE, { cls = '' } = {}) => `<span class="tile static ${special ? 'special' : ''} ${cls}" role="img" aria-label="${kindName(kind, special)}"><span class="tile-in"><span class="tile-face">${pieceSvg(kind, special)}</span></span></span>`;
