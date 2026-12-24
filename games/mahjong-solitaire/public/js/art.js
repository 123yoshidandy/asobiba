/**
 * 牌の絵（SVG と HTML）。絵柄は36種類、すべてここで描く
 * 絵柄は symbol としてページに一度だけ入れ、use で使い回す
 * 色だけで見分けないよう、どの絵柄も形がちがう（同じ色の絵柄が複数あっても、形で見分けられる）
 */

import { KIND_NAMES, KIND_COUNT } from './game.js';

const INK = '#2f2a3d';

// 絵柄ごとの絵（viewBox 0 0 32 32。輪郭は INK）
const ICONS = [
    // 0 りんご
    '<path d="M16 10.5c-2.6-2-9-1.8-9 5.6 0 5.8 4.2 10.4 7 10.4 1 0 1.4-.6 2-.6s1 .6 2 .6c2.8 0 7-4.6 7-10.4 0-7.4-6.4-7.6-9-5.6z" fill="#d93f3f"/><path d="M16 10.5c.2-2.6 1.4-4.6 3.6-5.6" fill="none"/><path d="M17.2 8.6c0-2.6 2.2-4 5-3.6-.2 2.8-2.2 4.2-5 3.6z" fill="#4aa24f"/>',
    // 1 さくらんぼ
    '<path d="M10 22 14.5 8M22 23 14.5 8" fill="none"/><circle cx="9.5" cy="23" r="5" fill="#d02f4a"/><circle cx="22.5" cy="23.5" r="5" fill="#d02f4a"/><path d="M14.5 8c3-2 6-1.5 8.5 0-3 1.2-5.5 1.2-8.5 0z" fill="#4aa24f"/>',
    // 2 レモン
    '<ellipse cx="16" cy="16" rx="11" ry="8" fill="#f1d13a" transform="rotate(-25 16 16)"/><circle cx="26.6" cy="10.8" r="2" fill="#f1d13a"/><circle cx="5.4" cy="21.2" r="2" fill="#f1d13a"/><path d="M11 18c1-3 3-5 6-5.6" fill="none" stroke="#fff6c4"/>',
    // 3 ぶどう
    '<path d="M16 10V6" fill="none"/><path d="M16 7c2-3 6-3.5 8-2-1 3-5 4-8 2z" fill="#4aa24f"/><circle cx="10.5" cy="14.5" r="4.2" fill="#7b4cc4"/><circle cx="21.5" cy="14.5" r="4.2" fill="#7b4cc4"/><circle cx="16" cy="14.5" r="4.2" fill="#7b4cc4"/><circle cx="13" cy="20.5" r="4.2" fill="#7b4cc4"/><circle cx="19" cy="20.5" r="4.2" fill="#7b4cc4"/><circle cx="16" cy="26" r="4" fill="#7b4cc4"/>',
    // 4 いちご
    '<path d="M6 11c0-2 3-3 10-3s10 1 10 3c0 7-5 15-10 17C11 26 6 18 6 11z" fill="#e0384f"/><g fill="#ffe08a" stroke="none"><circle cx="11" cy="14" r=".9"/><circle cx="16" cy="13" r=".9"/><circle cx="21" cy="14" r=".9"/><circle cx="13.5" cy="19" r=".9"/><circle cx="18.5" cy="19" r=".9"/><circle cx="16" cy="24" r=".9"/></g><path d="M8 9c3-2 5 0 8-2 3 2 5 0 8 2-2 2.4-5 2.6-8 1.2-3 1.4-6 1.2-8-1.2z" fill="#3f9b4a"/>',
    // 5 みかん
    '<circle cx="16" cy="18" r="10" fill="#f39a24"/><path d="M16 8.5c0-2 1.5-3 3.5-3.2-.2 2-1.6 3.2-3.5 3.2z" fill="#4aa24f"/><path d="M10 17c.6-2 2-3.2 3.6-3.6" fill="none" stroke="#ffd9a0"/>',
    // 6 スイカ
    '<path d="M3 12h26a13 13 0 0 1-26 0z" fill="#3f9b4a"/><path d="M6 12h20a10 10 0 0 1-20 0z" fill="#e0384f" stroke="none"/><g fill="' + INK + '" stroke="none"><ellipse cx="11" cy="16" rx=".9" ry="1.5"/><ellipse cx="16" cy="18" rx=".9" ry="1.5"/><ellipse cx="21" cy="16" rx=".9" ry="1.5"/></g>',
    // 7 さかな
    '<path d="M21 16l8-6.5v13z" fill="#3b82d6"/><ellipse cx="14" cy="16" rx="10.5" ry="7.5" fill="#3b82d6"/><path d="M11 9c2.5-2.5 6-2.5 7.5 0z" fill="#3b82d6"/><circle cx="8.8" cy="14" r="1.6" fill="#fff"/><circle cx="8.6" cy="14" r=".7" fill="' + INK + '" stroke="none"/><path d="M15 12c1.5 2.5 1.5 5.5 0 8" fill="none" stroke="#9cc4f2"/>',
    // 8 ことり
    '<path d="M12 27v2.5M18 27v2.5" fill="none"/><circle cx="15" cy="17" r="10" fill="#f2b632"/><path d="M24.5 14.5 30 17l-5.5 2.5z" fill="#e8742a"/><path d="M7.5 18.5c3-3.5 7.5-2.5 8.5 2-3.5 3-7 2-8.5-2z" fill="#e8a020"/><circle cx="19.5" cy="13.5" r="1.2" fill="' + INK + '" stroke="none"/><path d="M13.5 7c1 1.4 3 1.4 4.2 0" fill="none"/>',
    // 9 ねこ
    '<path d="M7.5 13 7 3l7.5 5.2zM24.5 13 25 3l-7.5 5.2z" fill="#b8bec9"/><circle cx="16" cy="18" r="10.5" fill="#b8bec9"/><ellipse cx="12" cy="16.5" rx="1.3" ry="1.8" fill="' + INK + '" stroke="none"/><ellipse cx="20" cy="16.5" rx="1.3" ry="1.8" fill="' + INK + '" stroke="none"/><path d="M14.4 20.4h3.2L16 22.2z" fill="#e87a90"/><path d="M16 22.2v1.4M13.4 24.6c1 .9 2.2.9 2.6-1 .4 1.9 1.6 1.9 2.6 1" fill="none" stroke-width="1.2"/><path d="M3.5 19l6 1M3.5 23l6-1.2M28.5 19l-6 1M28.5 23l-6-1.2" fill="none" stroke-width="1.1"/>',
    // 10 うさぎ
    '<ellipse cx="11.5" cy="8.5" rx="3.3" ry="7" fill="#f6eff4"/><ellipse cx="20.5" cy="8.5" rx="3.3" ry="7" fill="#f6eff4"/><ellipse cx="11.5" cy="9" rx="1.3" ry="4.4" fill="#f4a9c0" stroke="none"/><ellipse cx="20.5" cy="9" rx="1.3" ry="4.4" fill="#f4a9c0" stroke="none"/><circle cx="16" cy="20" r="9.5" fill="#f6eff4"/><circle cx="12.3" cy="19" r="1.2" fill="' + INK + '" stroke="none"/><circle cx="19.7" cy="19" r="1.2" fill="' + INK + '" stroke="none"/><path d="M14.7 22h2.6l-1.3 1.5z" fill="#e87a90"/><circle cx="9.5" cy="22.5" r="1.8" fill="#f9c2d2" stroke="none"/><circle cx="22.5" cy="22.5" r="1.8" fill="#f9c2d2" stroke="none"/>',
    // 11 きのこ
    '<path d="M11.5 17h9v7c0 2-1.5 3.5-4.5 3.5s-4.5-1.5-4.5-3.5z" fill="#f3e3c3"/><path d="M3.5 18c0-7.5 5-13 12.5-13s12.5 5.5 12.5 13z" fill="#d93f3f"/><g fill="#fff" stroke="none"><circle cx="10" cy="13.5" r="2.2"/><circle cx="17" cy="9.5" r="1.9"/><circle cx="22.5" cy="14" r="2.4"/></g>',
    // 12 ほし
    '<path d="M16 3.5l3.7 7.6 8.3 1.2-6 5.9 1.4 8.3L16 22.5l-7.4 4 1.4-8.3-6-5.9 8.3-1.2z" fill="#f2c230"/>',
    // 13 ハート
    '<path d="M16 27S4 19.5 4 11.5C4 7.5 7 5.5 10 5.5c2.5 0 4.7 1.3 6 3.5 1.3-2.2 3.5-3.5 6-3.5 3 0 6 2 6 6 0 8-12 15.5-12 15.5z" fill="#e8508f"/>',
    // 14 つき
    '<path d="M22 4.5A12 12 0 1 0 28 22 10 10 0 0 1 22 4.5z" fill="#f2c94c"/><circle cx="24" cy="21.5" r="1" fill="' + INK + '" stroke="none"/>',
    // 15 たいよう
    '<path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.8 6.8l2.8 2.8M22.4 22.4l2.8 2.8M25.2 6.8l-2.8 2.8M9.6 22.4l-2.8 2.8" fill="none" stroke="#f28a1e" stroke-width="2.8"/><circle cx="16" cy="16" r="6.5" fill="#f28a1e"/>',
    // 16 くも
    '<path d="M8 24a5 5 0 0 1-.5-9.9 7 7 0 0 1 13.4-2.2A5.5 5.5 0 0 1 23 24z" fill="#8ab8e8"/>',
    // 17 しずく
    '<path d="M16 3.5C12 10 7 14.5 7 20a9 9 0 0 0 18 0c0-5.5-5-10-9-16.5z" fill="#3aa0e0"/><path d="M11.5 20a4.5 4.5 0 0 0 3 4.2" fill="none" stroke="#bfe4fa"/>',
    // 18 はっぱ
    '<path d="M5 27C4 14 12 5 27 5c0 14-8 22-20 22z" fill="#4aa24f"/><path d="M5 27C11 19 17 13 24 8" fill="none" stroke="#c7ecc0"/>',
    // 19 はな
    '<g fill="#ee6a9b"><circle cx="16" cy="8.8" r="5"/><circle cx="23" cy="14" r="5"/><circle cx="20.3" cy="22.3" r="5"/><circle cx="11.7" cy="22.3" r="5"/><circle cx="9" cy="14" r="5"/></g><circle cx="16" cy="16.2" r="3.6" fill="#f2c230"/>',
    // 20 クローバー
    '<path d="M16 17c0 6 1 9 4 11" fill="none" stroke-width="2.4"/><g fill="#3f9b4a"><circle cx="11" cy="10.5" r="5.5"/><circle cx="21" cy="10.5" r="5.5"/><circle cx="11" cy="20" r="5.5"/><circle cx="21" cy="20" r="5.5"/></g><circle cx="16" cy="15.2" r="3" fill="#3f9b4a" stroke="none"/>',
    // 21 ベル
    '<path d="M16 4c-5 0-7.5 4-7.5 9 0 5-2 7-3.5 9h22c-1.5-2-3.5-4-3.5-9 0-5-2.5-9-7.5-9z" fill="#f2c230"/><path d="M13 24.5a3 3 0 0 0 6 0z" fill="#e8742a"/><circle cx="16" cy="4" r="1.6" fill="#f2c230"/>',
    // 22 かぎ
    '<path d="M14 14l12 12M22 22l3-3M25 25l3-3" fill="none" stroke="' + INK + '" stroke-width="5.4"/><path d="M14 14l12 12M22 22l3-3M25 25l3-3" fill="none" stroke="#d9a441" stroke-width="2.6"/><circle cx="10" cy="10" r="6" fill="#d9a441"/><circle cx="10" cy="10" r="2.2" fill="#fff6dd"/>',
    // 23 はた
    '<path d="M8 4v25" fill="none" stroke-width="2.4"/><path d="M8 5h18l-4 5.5 4 5.5H8z" fill="#d93f3f"/>',
    // 24 いかり
    '<g fill="none" stroke="#2f4a7a" stroke-width="2.8"><circle cx="16" cy="7" r="3"/><path d="M16 10v18M10 15h12M4.5 19c.8 6 5.5 9 11.5 9s10.7-3 11.5-9M2.5 20l2.4-2.4 2.8 2.6M29.5 20l-2.4-2.4-2.8 2.6"/></g>',
    // 25 おうかん
    '<path d="M4 25 3 9l7 6 6-9 6 9 7-6-1 16z" fill="#f2c230"/><g fill="#d93f3f"><circle cx="9" cy="21" r="1.6"/><circle cx="16" cy="21" r="1.6"/><circle cx="23" cy="21" r="1.6"/></g>',
    // 26 ほうせき
    '<path d="M9 5h14l6 8-13 15L3 13z" fill="#27b0b0"/><path d="M3 13h26M9 5l4 8 3 15 3-15 4-8" fill="none" stroke-width="1.1"/>',
    // 27 かさ
    '<path d="M16 16v9.5a3 3 0 0 1-6 0" fill="none" stroke-width="2.4"/><path d="M3 16A13 11 0 0 1 29 16Q25.75 20.5 22.5 16Q19.25 20.5 16 16Q12.75 20.5 9.5 16Q6.25 20.5 3 16Z" fill="#8e55c9"/>',
    // 28 き
    '<rect x="14" y="22" width="4" height="7" fill="#8a5a33"/><path d="M16 8 4 22h24z" fill="#4aa24f"/><path d="M16 3 7 14h18z" fill="#3f9b4a"/>',
    // 29 ゆき
    '<path d="M16 3v26M4.7 9.5l22.6 13M4.7 22.5l22.6-13M12.5 5.5 16 9l3.5-3.5M12.5 26.5 16 23l3.5 3.5" fill="none" stroke="#4a9fd8" stroke-width="2.6"/>',
    // 30 いなずま
    '<path d="M18 2 6 18h8l-3 12 15-18h-8z" fill="#f2b030"/>',
    // 31 おんぷ
    '<path d="M15.5 23V6l11-2v15" fill="none" stroke-width="2.4"/><ellipse cx="11" cy="24" rx="5" ry="3.8" fill="#7b4cc4" transform="rotate(-20 11 24)"/><ellipse cx="22" cy="20.5" rx="5" ry="3.8" fill="#7b4cc4" transform="rotate(-20 22 20.5)"/>',
    // 32 てんとうむし
    '<path d="M11 6 8.5 2.5M21 6l2.5-3.5" fill="none"/><circle cx="16" cy="18" r="11" fill="#d93f3f"/><path d="M7.2 11.5A10 7 0 0 1 24.8 11.5 11 11 0 0 0 7.2 11.5z" fill="' + INK + '"/><path d="M16 8v21" fill="none"/><g fill="' + INK + '" stroke="none"><circle cx="11" cy="19" r="2"/><circle cx="21" cy="19" r="2"/><circle cx="12" cy="25" r="1.5"/><circle cx="20" cy="25" r="1.5"/></g>',
    // 33 まと
    '<circle cx="16" cy="16" r="12.5" fill="#d93f3f"/><circle cx="16" cy="16" r="8.5" fill="#fff"/><circle cx="16" cy="16" r="4.5" fill="#d93f3f"/>',
    // 34 いえ
    '<path d="M7 14v14h18V14" fill="#f0d9a8"/><rect x="13.5" y="19" width="5" height="9" fill="#8a5a33"/><path d="M3 15 16 4l13 11z" fill="#d9603a"/>',
    // 35 アイス
    '<path d="M10 16h12L16 30z" fill="#e0a85a"/><path d="M12.5 21l6 0M14.2 25h3.6" fill="none" stroke-width="1.1"/><circle cx="16" cy="11" r="7.5" fill="#f5a3c0"/><circle cx="16" cy="3.8" r="2" fill="#d93f3f"/>'
];

export const kindName = (kind) => KIND_NAMES[kind];

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${ICONS.slice(0, KIND_COUNT).map((icon, kind) =>
    `<symbol id="kind-${kind}" viewBox="0 0 32 32"><g stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${icon}</g></symbol>`).join('')}</svg>`;

export const kindIcon = (kind) => `<svg class="kind" viewBox="0 0 32 32" aria-hidden="true"><use href="#kind-${kind}"/></svg>`;

// 盤の上の牌（位置は ui.js が transform で決める）
export function createTileElement(cell) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tile';
    el.dataset.cell = String(cell);
    el.innerHTML = '<span class="tile-in"><span class="tile-face"></span></span>';
    return el;
}

// 牌の絵柄を入れ替える
export function setTileKind(el, kind) {
    if (el.dataset.kind === String(kind)) return;
    el.dataset.kind = String(kind);
    el.setAttribute('aria-label', KIND_NAMES[kind] ?? 'ふせた牌'); // 範囲外は、対戦で絵柄が見えない牌
    el.querySelector('.tile-face').innerHTML = KIND_NAMES[kind] ? kindIcon(kind) : '';
}

// 置いて見せるだけの牌（タイトルの絵・遊び方の図）
export const tileHtml = (kind, { cls = '' } = {}) => `<span class="tile static ${cls}" role="img" aria-label="${KIND_NAMES[kind]}"><span class="tile-in"><span class="tile-face">${kindIcon(kind)}</span></span></span>`;
