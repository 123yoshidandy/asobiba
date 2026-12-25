/**
 * 絵（すべて自作の SVG）
 * 石は丸い。黒は玄武岩（つやのある黒）、白はさんご（くすんだ白）。色だけで区別しないよう、白には細い輪郭、黒には光の点がある
 * 石の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    draw: '<circle cx="12" cy="12" r="9"/><path d="M8 10h8M8 14h8"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

const PIECES = {
    p1: `<circle cx="50" cy="55" r="42" fill="#000" fill-opacity=".3"/>
        <circle cx="50" cy="50" r="42" fill="url(#g-black)" stroke="#000" stroke-width="3"/>
        <ellipse cx="36" cy="33" rx="13" ry="8" fill="#fff" fill-opacity=".28" transform="rotate(-30 36 33)"/>`,
    p2: `<circle cx="50" cy="55" r="42" fill="#000" fill-opacity=".25"/>
        <circle cx="50" cy="50" r="42" fill="url(#g-white)" stroke="#8d7a5c" stroke-width="3"/>
        <circle cx="34" cy="40" r="3.5" fill="#b9a784" fill-opacity=".55"/><circle cx="60" cy="62" r="4.5" fill="#b9a784" fill-opacity=".45"/><circle cx="64" cy="34" r="2.5" fill="#b9a784" fill-opacity=".5"/>
        <ellipse cx="36" cy="33" rx="13" ry="8" fill="#fff" fill-opacity=".7" transform="rotate(-30 36 33)"/>`
};
// 王（スルタン）：石の上に、金の冠と、内側の輪
const CROWN = `<circle cx="50" cy="50" r="30" fill="none" stroke="#f0c64a" stroke-width="3"/>
        <path d="M30 62L27 38l15 12 8-18 8 18 15-12-3 24z" fill="#f0c64a" stroke="#7a5200" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="30" y="62" width="40" height="6" rx="2" fill="#e0a82a" stroke="#7a5200" stroke-width="2.5"/>`;
PIECES.p3 = `${PIECES.p1}${CROWN}`;
PIECES.p4 = `${PIECES.p2}${CROWN}`;

const DEFS = `
    <radialGradient id="g-black" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#5b5f66"/><stop offset=".45" stop-color="#22252a"/><stop offset="1" stop-color="#08090b"/></radialGradient>
    <radialGradient id="g-white" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f1e8d6"/><stop offset="1" stop-color="#d4c4a2"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 石1つ（1 黒の駒・2 白の駒・3 黒の王・4 白の王）
export const pieceSvg = (side, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-p${side}"/></svg>`;
