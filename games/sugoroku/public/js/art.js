/**
 * 絵（すべて自作の SVG）：サイコロ・駒・マスの絵（東海道・お菓子の国・宇宙）
 * マスの絵は 24 × 24 の枠に、色つきの平らな絵として描く（盤の背景は明るくても暗くても読める）
 */

// ---- サイコロ ----
const L = 27;
const M = 50;
const R = 73;
const PIPS = {
    1: [[M, M]],
    2: [[R, L], [L, R]],
    3: [[R, L], [M, M], [L, R]],
    4: [[L, L], [R, L], [L, R], [R, R]],
    5: [[L, L], [R, L], [M, M], [L, R], [R, R]],
    6: [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]]
};

export function pipsSvg(value) {
    return (PIPS[value] ?? []).map(([x, y]) => `<circle class="pip" cx="${x}" cy="${y}" r="${value === 1 ? 12 : 9.5}"/>`).join('');
}

// 0 は、まだ振っていない面（「?」）
export function dieSvg(value, cls = '') {
    return `<svg class="die-face ${cls} ${value ? '' : 'blank'}" viewBox="0 0 100 100" aria-hidden="true">
        <rect class="face" x="4" y="4" width="92" height="92" rx="22"/>
        <g class="pips">${value ? pipsSvg(value) : '<text x="50" y="66" text-anchor="middle" class="q">?</text>'}</g>
    </svg>`;
}

// ---- 駒 ----
export const SEAT_COLORS = ['#e8503e', '#3f83e8', '#33a86b', '#e6a91e'];
export const SEAT_NAMES = ['赤', '青', '緑', '黄'];

// 駒：色つきの丸い駒に席の番号。hop の動きは外側の .token と内側の .token-body で分ける
export function tokenHtml(seat, { you = false } = {}) {
    return `<div class="token t${seat}${you ? ' you' : ''}" data-seat="${seat}"><span class="token-body"><i>${seat + 1}</i></span></div>`;
}

// ---- マスの絵 ----
const S = (body, extra = '') => `<svg class="cell-ic" viewBox="0 0 24 24" aria-hidden="true" ${extra}>${body}</svg>`;
const line = 'stroke="#3d2b1f" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"';

const ICONS = {
    // 東海道
    bridge: S(`<path d="M2 14Q12 3 22 14" fill="none" stroke="#9b4a2c" stroke-width="2.4" stroke-linecap="round"/><path d="M1.5 14.5h21" stroke="#9b4a2c" stroke-width="2" stroke-linecap="round"/><path d="M6 15v5M12 15v5M18 15v5" stroke="#9b4a2c" stroke-width="1.6"/><path d="M2 21.5q2-1.4 4 0t4 0 4 0 4 0 4 0" fill="none" stroke="#4a90d9" stroke-width="1.4" stroke-linecap="round"/>`),
    inn: S(`<path d="M2 11.5 12 4l10 7.5z" fill="#b8502f" ${line}/><rect x="4.5" y="11.5" width="15" height="8.5" fill="#f2dcae" ${line}/><rect x="10" y="14" width="4" height="6" fill="#6b4226"/><path d="M6.5 14h2.5M15 14h2.5" stroke="#3d2b1f" stroke-width="1.2"/>`),
    mountain: S(`<path d="M1 20.5 9 6.5l5 8 3-4.5 6 10.5z" fill="#4f8a62" ${line}/><path d="M9 6.5l2.2 3.6-1.4-.8L9 11l-.9-1.7-1.5.8z" fill="#fff"/>`),
    boat: S(`<path d="M3 15h18l-3.2 5H6.2z" fill="#9a6232" ${line}/><path d="M12 3v11.5" stroke="#3d2b1f" stroke-width="1.2"/><path d="M12.8 4.5v9H19z" fill="#fff" ${line}/><path d="M1.5 21.5q2-1.3 4 0t4 0 4 0 4 0 4 0" fill="none" stroke="#4a90d9" stroke-width="1.2" stroke-linecap="round"/>`),
    tea: S(`<path d="M4 10h14v2.5a7 7 0 0 1-14 0z" fill="#f6f0e0" ${line}/><path d="M18 11h1.5a2.2 2.2 0 0 1 0 4.4H17.6" fill="none" stroke="#3d2b1f" stroke-width="1.2"/><path d="M8 3.5q1.4 1.8 0 3.6M12 3q1.4 2 0 4" fill="none" stroke="#9aa" stroke-width="1.2" stroke-linecap="round"/><path d="M6 12.5h10" stroke="#6aa84f" stroke-width="2.4" stroke-linecap="round"/>`),
    pine: S(`<rect x="10.6" y="16" width="2.8" height="5.5" fill="#7a4a24"/><path d="M12 2.5 6.5 10h3L5 15.8h14L14.5 10h3z" fill="#2f7d4a" ${line}/>`),
    castle: S(`<path d="M3 21V10h3V7l1.5-1.5L9 7v3h6V7l1.5-1.5L18 7v3h3v11z" fill="#efe6d2" ${line}/><path d="M6 8h3M15 8h3" stroke="#4a6fa5" stroke-width="2.4"/><path d="M10 21v-5a2 2 0 0 1 4 0v5z" fill="#6b4226"/><path d="M3 10.2h18" stroke="#3d2b1f" stroke-width="1"/>`),
    shrine: S(`<path d="M2.5 6.5q9.5 2 19 0" fill="none" stroke="#d1402b" stroke-width="2.4" stroke-linecap="round"/><path d="M5 10.5h14" stroke="#d1402b" stroke-width="2" stroke-linecap="round"/><path d="M7 7v13.5M17 7v13.5" stroke="#d1402b" stroke-width="2.4"/><path d="M12 6.5v4" stroke="#d1402b" stroke-width="1.6"/>`),
    wave: S(`<path d="M1.5 9q2.5-3 5 0t5 0 5 0 5 0" fill="none" stroke="#3b82c4" stroke-width="2" stroke-linecap="round"/><path d="M1.5 14q2.5-3 5 0t5 0 5 0 5 0" fill="none" stroke="#5aa2de" stroke-width="2" stroke-linecap="round"/><path d="M1.5 19q2.5-3 5 0t5 0 5 0 5 0" fill="none" stroke="#7ab8e8" stroke-width="2" stroke-linecap="round"/>`),
    // お菓子の国
    candy: S(`<path d="M2.5 8.5l4.5 3.5-4.5 3.5zM21.5 8.5L17 12l4.5 3.5z" fill="#ffd1e0" ${line}/><circle cx="12" cy="12" r="6.2" fill="#ff7aa8" ${line}/><path d="M8 9.5q4 2 8 0M7.5 13.5q4.5 2.4 9 0" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>`),
    cookie: S(`<circle cx="12" cy="12" r="9" fill="#d9a064" ${line}/><circle cx="8.5" cy="9" r="1.5" fill="#5a3320"/><circle cx="14.5" cy="8" r="1.3" fill="#5a3320"/><circle cx="15.5" cy="14" r="1.6" fill="#5a3320"/><circle cx="9.5" cy="15" r="1.4" fill="#5a3320"/>`),
    cake: S(`<path d="M3 20h18v-6H3z" fill="#f7c4d4" ${line}/><path d="M3 14h18v-3.5H3z" fill="#fff6e6" ${line}/><path d="M4 11q2 2 4 0t4 0 4 0 4 0" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M12 10.5V7" stroke="#3d2b1f" stroke-width="1.3"/><circle cx="12" cy="5.6" r="1.7" fill="#e8503e" ${line}/>`),
    icecream: S(`<path d="M7 11.5h10L12 22z" fill="#e3a85c" ${line}/><circle cx="9.5" cy="9" r="3.6" fill="#ffd1e0" ${line}/><circle cx="14.5" cy="9" r="3.6" fill="#b9e6d3" ${line}/><circle cx="12" cy="5.8" r="3.4" fill="#fff1c9" ${line}/>`),
    choco: S(`<rect x="3" y="4" width="18" height="16" rx="2.4" fill="#7a4a2a" ${line}/><path d="M9 4v16M15 4v16M3 9.3h18M3 14.7h18" stroke="#4a2a16" stroke-width="1.1"/>`),
    donut: S(`<path fill-rule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6z" fill="#f6a8c0" ${line}/><path d="M7 8l1.5 1M16 7.5l-1 1.5M18 13l-1.6.3M6 14.5l1.5-.5M12 19l-.4-1.5" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>`),
    jelly: S(`<path d="M4.5 20h15l-1.5-9q-.5-6-6-6t-6 6z" fill="#7be0a6" fill-opacity=".85" ${line}/><path d="M8.5 11q.5-3 3-3.5" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>`),
    pudding: S(`<path d="M5 20h14l-1.6-10H6.6z" fill="#ffd966" ${line}/><path d="M6.4 10q5.6-3 11.2 0 0-2.4-5.6-2.4T6.4 10z" fill="#8a4a20" ${line}/><circle cx="12" cy="6" r="1.6" fill="#e8503e" ${line}/>`),
    lolli: S(`<path d="M12 12.5V22" stroke="#cfc7bb" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="9" r="6.5" fill="#ffd1e0" ${line}/><path d="M12 9m0 0a1.6 1.6 0 1 1 1.6 1.6 3.2 3.2 0 1 1-3.2-3.2 4.8 4.8 0 1 1 4.8 4.8" fill="none" stroke="#ff4f8a" stroke-width="1.5" stroke-linecap="round"/>`),
    cloud: S(`<path d="M6.5 18a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6-1A4.5 4.5 0 0 1 17.5 18z" fill="#fff" stroke="#8fa0c8" stroke-width="1.2" stroke-linejoin="round"/>`),
    star: S(`<path d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.7 6.6 19.7l1-6.1-4.4-4.3 6.1-.9z" fill="#ffcf3f" ${line}/>`),
    // 宇宙
    planet: S(`<circle cx="12" cy="12" r="6" fill="#e58c4f" ${line}/><path d="M7 10.5q5-2 10 0" fill="none" stroke="#f6c98f" stroke-width="1.4"/><path d="M1.8 15.5C5 11 17 6 22.2 8.5 20 12 7 18 1.8 15.5z" fill="none" stroke="#8fd0ff" stroke-width="1.5" stroke-linejoin="round" opacity=".9"/>`),
    rocket: S(`<path d="M12 2.5q5 3.2 4.2 11.5H7.8Q7 5.7 12 2.5z" fill="#f4f6fb" ${line}/><circle cx="12" cy="9" r="2.1" fill="#4aa3e8" ${line}/><path d="M7.8 14l-3.3 3.6L7.4 17zM16.2 14l3.3 3.6-2.9-.6z" fill="#e8503e" ${line}/><path d="M10 14.5q2 5 4 0z" fill="#ffb347" ${line}/>`),
    moon: S(`<path d="M16.5 3.5a9 9 0 1 0 4 13 7.2 7.2 0 0 1-4-13z" fill="#f2e6a8" ${line}/><circle cx="9" cy="13" r="1.3" fill="#d7c785"/><circle cx="12.5" cy="17.5" r="1" fill="#d7c785"/>`),
    ufo: S(`<ellipse cx="12" cy="14" rx="9.5" ry="3.8" fill="#9aa8c8" ${line}/><path d="M7.5 13q.5-6 4.5-6t4.5 6z" fill="#8fe0ff" fill-opacity=".9" ${line}/><circle cx="7" cy="14.2" r=".9" fill="#ffd166"/><circle cx="12" cy="15.4" r=".9" fill="#ffd166"/><circle cx="17" cy="14.2" r=".9" fill="#ffd166"/>`),
    hole: S(`<circle cx="12" cy="12" r="9.3" fill="#2a1d5e" ${line}/><circle cx="12" cy="12" r="6.4" fill="#120b33"/><path d="M12 12m0 0a1.4 1.4 0 1 1 1.4 1.4 2.8 2.8 0 1 1-2.8-2.8 4.2 4.2 0 1 1 4.2 4.2" fill="none" stroke="#b79bff" stroke-width="1.2" stroke-linecap="round"/>`),
    comet: S(`<path d="M3 21 15 9" stroke="#8fd0ff" stroke-width="2.6" stroke-linecap="round"/><path d="M3 15l8-6M9 21l6-8" stroke="#bfe6ff" stroke-width="1.4" stroke-linecap="round"/><circle cx="16.5" cy="7.5" r="4.2" fill="#fff6c9" ${line}/>`),
    sat: S(`<rect x="9" y="8.5" width="6" height="7" rx="1.2" fill="#c9d1e6" ${line}/><path d="M2 9h5.5v6H2zM16.5 9H22v6h-5.5z" fill="#4a7fd1" ${line}/><path d="M7.5 12h1.5M15 12h1.5" stroke="#3d2b1f" stroke-width="1.2"/><path d="M12 8.5V5" stroke="#3d2b1f" stroke-width="1.2"/><circle cx="12" cy="4.4" r="1.1" fill="#ffd166"/>`),
    station: S(`<path d="M12 3v18M3 12h18" stroke="#c9d1e6" stroke-width="3.4" stroke-linecap="round"/><circle cx="12" cy="12" r="3.6" fill="#e8ecf8" ${line}/><path d="M3.5 8.5h3v7h-3zM17.5 8.5h3v7h-3z" fill="#4a7fd1" ${line}/>`),
    meteor: S(`<path d="M3 5l9 6M2 10l7 4" stroke="#ffb347" stroke-width="1.6" stroke-linecap="round"/><path d="M13 9.5l4.5-1.5 3 3.4-.8 4.8-4.4 2.6-4-2-.9-4.2z" fill="#9a8f84" ${line}/><circle cx="15.5" cy="12" r="1" fill="#6f665d"/><circle cx="17.8" cy="14.5" r=".8" fill="#6f665d"/>`)
};

export const ICON_IDS = Object.keys(ICONS);
export const iconSvg = (id) => ICONS[id] ?? ICONS.star;

// 旗（ふりだし・ゴールの印）
export const flagSvg = S(`<path d="M6 21V3.5" stroke="#3d2b1f" stroke-width="1.6" stroke-linecap="round"/><path d="M6.5 4.5h12l-3 4 3 4h-12z" fill="#e8503e" ${line}/>`);

// 盤の絵（タイトルの飾り）：曲がる道と駒とサイコロ
export function titleArt() {
    const token = (x, y, seat) => `<g transform="translate(${x} ${y})"><circle r="8.5" fill="${SEAT_COLORS[seat]}" stroke="#fff" stroke-width="2.2"/><text y="3.6" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">${seat + 1}</text></g>`;
    return `<svg viewBox="0 0 220 76" class="title-svg" aria-hidden="true">
        <path d="M8 60C40 60 40 20 72 20S104 56 138 56 176 22 212 22" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="15" stroke-linecap="round"/>
        <path d="M8 60C40 60 40 20 72 20S104 56 138 56 176 22 212 22" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-dasharray="1 7" stroke-linecap="round"/>
        ${token(24, 58, 0)}${token(72, 20, 1)}${token(122, 55, 2)}${token(190, 28, 3)}
        <g transform="translate(176 58) rotate(12)"><rect x="-11" y="-11" width="22" height="22" rx="6" fill="#fbf8f0" stroke="rgba(0,0,0,.25)" stroke-width="1.4"/>
        <circle cx="-4.6" cy="-4.6" r="1.8" fill="#1d2433"/><circle cx="4.6" cy="-4.6" r="1.8" fill="#1d2433"/><circle cx="0" cy="0" r="1.8" fill="#1d2433"/><circle cx="-4.6" cy="4.6" r="1.8" fill="#1d2433"/><circle cx="4.6" cy="4.6" r="1.8" fill="#1d2433"/></g>
    </svg>`;
}
