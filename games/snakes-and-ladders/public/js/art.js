/**
 * 絵（すべて自作の SVG）：サイコロ・駒・券・タイトルの飾り
 * 盤のはしご・ヘビは board-view.js が描く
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

// ---- 目えらび券 ----
// 切り込みのある券に、サイコロの目（5）を描いた絵
export const ticketSvg = `<svg class="ticket-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5h18v3.2a2.3 2.3 0 0 0 0 4.6v3.2H3v-3.2a2.3 2.3 0 0 0 0-4.6z" fill="#ffd45a" stroke="#7a4f00" stroke-width="1.3" stroke-linejoin="round"/><g fill="#7a4f00"><circle cx="9.5" cy="9.6" r="1.1"/><circle cx="14.5" cy="9.6" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="9.5" cy="14.4" r="1.1"/><circle cx="14.5" cy="14.4" r="1.1"/></g></svg>`;

// ---- タイトルの飾り ----
// はしごと、ヘビと、駒とサイコロ
export function titleArt() {
    const token = (x, y, seat) => `<g transform="translate(${x} ${y})"><circle r="8.5" fill="${SEAT_COLORS[seat]}" stroke="#fff" stroke-width="2.2"/><text y="3.6" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">${seat + 1}</text></g>`;
    return `<svg viewBox="0 0 220 76" class="title-svg" aria-hidden="true">
        <g stroke="#c98a3b" stroke-linecap="round">
            <path d="M34 68 52 10M52 72 70 14" stroke-width="4.5" fill="none"/>
            <path d="M40 54 58 58M44 40 62 44M48 26 66 30M43 47l17 4M47 33l17 4" stroke-width="3" fill="none"/>
        </g>
        <path d="M168 8C196 14 140 26 164 38S196 52 150 70" fill="none" stroke="#2f2a55" stroke-width="12" stroke-linecap="round"/>
        <path d="M168 8C196 14 140 26 164 38S196 52 150 70" fill="none" stroke="#5fcf86" stroke-width="9" stroke-linecap="round"/>
        <path d="M168 8C196 14 140 26 164 38S196 52 150 70" fill="none" stroke="#2f7d4a" stroke-width="2.4" stroke-dasharray="3 7" stroke-linecap="round"/>
        <circle cx="171" cy="9" r="8" fill="#5fcf86" stroke="#2f2a55" stroke-width="2"/><circle cx="168" cy="7" r="1.8" fill="#fff"/><circle cx="174" cy="7" r="1.8" fill="#fff"/><circle cx="168.3" cy="7.3" r=".9" fill="#222"/><circle cx="174.3" cy="7.3" r=".9" fill="#222"/>
        ${token(30, 66, 0)}${token(62, 34, 1)}${token(108, 54, 2)}
        <g transform="translate(112 22) rotate(12)"><rect x="-12" y="-12" width="24" height="24" rx="6.5" fill="#fbf8f0" stroke="rgba(0,0,0,.25)" stroke-width="1.4"/>
        <circle cx="-5" cy="-5" r="1.9" fill="#1d2433"/><circle cx="5" cy="-5" r="1.9" fill="#1d2433"/><circle cx="0" cy="0" r="1.9" fill="#1d2433"/><circle cx="-5" cy="5" r="1.9" fill="#1d2433"/><circle cx="5" cy="5" r="1.9" fill="#1d2433"/></g>
    </svg>`;
}
