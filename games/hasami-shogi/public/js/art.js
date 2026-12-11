/**
 * 絵（すべて自作の SVG）
 * 駒は「歩」の駒（五角形）。色だけで区別しないよう、向きも違う：
 *   盤の下側の陣営は上向き、上側の陣営は下向き（board-svg.js が回す）。先手は黒い字、後手は朱の字
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

const piece = (ink, edge) => `<path d="M50 6 80 24 90 92H10L20 24z" fill="#000" fill-opacity=".25" transform="translate(0 3)"/>
    <path d="M50 6 80 24 90 92H10L20 24z" fill="url(#g-wood)" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M50 14 74 28 82 84H18L26 28z" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>
    <text x="50" y="72" text-anchor="middle" font-size="58" font-weight="800" fill="${ink}" font-family="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP','Noto Serif CJK JP',serif">歩</text>`;

const PIECES = {
    p1: piece('#1b1410', '#4a3115'),
    p2: piece('#b3261e', '#4a3115')
};

const DEFS = `
    <linearGradient id="g-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe9bd"/><stop offset=".55" stop-color="#f0d08a"/><stop offset="1" stop-color="#d9b062"/></linearGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（陣営 1 先手・2 後手。下向きにしたいときは down）
export const pieceSvg = (side, cls = '', down = false) => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-p${side}"${down ? ' transform="rotate(180 50 50)"' : ''}/></svg>`;

export const SIDE_NAME = { 1: '先手', 2: '後手' };
