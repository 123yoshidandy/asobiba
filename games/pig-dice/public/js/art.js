/**
 * 絵（自作の SVG）：サイコロ・ぶたの顔・ぶたの貯金箱
 * サイコロは、角の丸い白い面に、目を丸い穴として打つ。0 はまだ振っていない面（目なし）。1の目は赤い（ピッグでは「1」が危険な目）
 */

// 目の位置（100 × 100 の面の上）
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
    return (PIPS[value] ?? []).map(([x, y]) => `<circle class="pip${value === 1 ? ' one' : ''}" cx="${x}" cy="${y}" r="${value === 1 ? 13 : 9}"/>`).join('');
}

export function dieSvg(value, cls = '') {
    return `<svg class="die-face ${cls} ${value === 0 ? 'blank' : ''}" viewBox="0 0 100 100" aria-hidden="true">
        <rect class="face" x="3" y="3" width="94" height="94" rx="20"/>
        <g class="pips">${pipsSvg(value)}</g>
    </svg>`;
}

// 小さいサイコロ（遊び方の図で使う）
export const miniDie = (value) => dieSvg(value, 'mini');

// ぶたの顔（タイトルの絵）
export function pigFaceSvg(cls = '') {
    return `<svg class="pig-face ${cls}" viewBox="0 0 100 100" aria-hidden="true">
        <path d="M25 33 L17 11 Q38 12 46 27 Z" fill="#ff8fb1"/><path d="M75 33 L83 11 Q62 12 54 27 Z" fill="#ff8fb1"/>
        <path d="M26 30 L22 17 Q34 19 40 28 Z" fill="#ff5f93"/><path d="M74 30 L78 17 Q66 19 60 28 Z" fill="#ff5f93"/>
        <ellipse cx="50" cy="52" rx="31" ry="28" fill="#ffb8cf"/>
        <circle cx="29" cy="58" r="4.5" fill="#ff7aa8" opacity=".55"/><circle cx="71" cy="58" r="4.5" fill="#ff7aa8" opacity=".55"/>
        <g class="pig-eyes"><circle cx="38.5" cy="45" r="3.6" fill="#2a1530"/><circle cx="61.5" cy="45" r="3.6" fill="#2a1530"/>
        <circle cx="39.6" cy="43.8" r="1.1" fill="#fff"/><circle cx="62.6" cy="43.8" r="1.1" fill="#fff"/></g>
        <ellipse cx="50" cy="61" rx="13.5" ry="10" fill="#ff8fb1"/>
        <ellipse cx="45" cy="61" rx="2.2" ry="3.4" fill="#a8305e"/><ellipse cx="55" cy="61" rx="2.2" ry="3.4" fill="#a8305e"/>
    </svg>`;
}

// ぶたの貯金箱（止めた点が入る先）。横向きで、背中にコインの口がある
export function piggyBankSvg(cls = '') {
    return `<svg class="piggy ${cls}" viewBox="0 0 120 84" aria-hidden="true">
        <ellipse cx="58" cy="78" rx="38" ry="4" fill="rgba(0,0,0,.28)"/>
        <rect x="34" y="60" width="11" height="16" rx="4" fill="#ff8fb1"/><rect x="72" y="60" width="11" height="16" rx="4" fill="#ff8fb1"/>
        <path d="M18 40 Q10 30 18 24" fill="none" stroke="#ff8fb1" stroke-width="5" stroke-linecap="round"/>
        <ellipse cx="56" cy="46" rx="40" ry="28" fill="#ffb8cf"/>
        <path d="M76 22 L84 8 Q94 14 92 28 Z" fill="#ff8fb1"/><path d="M79 24 L84 14 Q89 17 89 26 Z" fill="#ff5f93"/>
        <ellipse cx="95" cy="48" rx="13" ry="11" fill="#ff8fb1"/>
        <ellipse cx="92" cy="48" rx="2" ry="3.2" fill="#a8305e"/><ellipse cx="99" cy="48" rx="2" ry="3.2" fill="#a8305e"/>
        <circle cx="84" cy="38" r="3.2" fill="#2a1530"/><circle cx="85" cy="37" r="1" fill="#fff"/>
        <rect class="slot" x="40" y="19" width="26" height="6" rx="3" fill="#7a2a55"/>
    </svg>`;
}
