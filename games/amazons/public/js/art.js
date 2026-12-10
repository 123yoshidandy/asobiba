/**
 * 絵（すべて自作の SVG）
 * 女王は、王冠をかぶった駒。色だけで区別しないよう、朱は胸に塗りつぶしのひし形、白は胸に抜きの輪を入れる
 * 矢が落ちたマスは、焦げた石板に、骨色の矢が斜めに刺さった絵
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    back: '<path d="M10 7L5 12l5 5"/><path d="M5 12h9a5 5 0 0 1 0 10"/>'
};

// 女王（viewBox 0 0 100 100）。足もと中心 (50, 86)、頭の王冠が上
const crown = (fill, stroke) => `
    <path d="M27 40L31 17L41 30L50 12L59 30L69 17L73 40Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="31" cy="15" r="4" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/><circle cx="50" cy="10" r="4.4" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/><circle cx="69" cy="15" r="4" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
const body = (grad, stroke) => `
    <ellipse cx="50" cy="87" rx="31" ry="8" fill="${grad}" stroke="${stroke}" stroke-width="3"/>
    <path d="M28 86C30 66 36 54 40 42L60 42C64 54 70 66 72 86Z" fill="${grad}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
    <ellipse cx="50" cy="42" rx="12" ry="4.6" fill="${grad}" stroke="${stroke}" stroke-width="2.6"/>`;

const QUEENS = {
    red: `${body('url(#g-red)', '#5a1608')}${crown('#f7d460', '#6b4a00')}
        <path d="M50 56L58 66L50 76L42 66Z" fill="#ffe9a8" stroke="#5a1608" stroke-width="2" stroke-linejoin="round"/>
        <ellipse cx="41" cy="60" rx="4" ry="9" fill="#fff" fill-opacity=".3" transform="rotate(12 41 60)"/>`,
    white: `${body('url(#g-white)', '#4b4a52')}${crown('#f7d460', '#6b4a00')}
        <circle cx="50" cy="66" r="7" fill="none" stroke="#5c5a66" stroke-width="3.4"/>
        <ellipse cx="41" cy="60" rx="4" ry="9" fill="#fff" fill-opacity=".7" transform="rotate(12 41 60)"/>`
};

// 落ちた矢（焦げた石板に、斜めに刺さる）。viewBox 0 0 100 100
const STUCK = `
    <rect x="3" y="3" width="94" height="94" rx="10" fill="url(#g-burn)"/>
    <path d="M14 10L30 22L22 34L8 26Z" fill="#000" fill-opacity=".18"/>
    <g stroke-linecap="round" stroke-linejoin="round">
        <path d="M24 78L70 32" stroke="#16100c" stroke-width="9"/>
        <path d="M24 78L70 32" stroke="#e8dcb8" stroke-width="5.2"/>
        <path d="M66 20L82 18L80 34L72 28Z" fill="#e8dcb8" stroke="#16100c" stroke-width="3"/>
        <path d="M20 66L30 70L34 80L24 78Z M14 72L22 74L26 82L16 82Z" fill="#c84b32" stroke="#16100c" stroke-width="2.4"/>
    </g>
    <circle cx="76" cy="74" r="3" fill="#ff8a3c" fill-opacity=".7"/><circle cx="26" cy="22" r="2.2" fill="#ff8a3c" fill-opacity=".55"/>`;

const DEFS = `
    <radialGradient id="g-red" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ff8a62"/><stop offset=".55" stop-color="#d9442a"/><stop offset="1" stop-color="#8f2512"/></radialGradient>
    <radialGradient id="g-white" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#e9e6dc"/><stop offset="1" stop-color="#b9b6ab"/></radialGradient>
    <radialGradient id="g-burn" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="#2d2723"/><stop offset="1" stop-color="#14100e"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const queens = Object.entries(QUEENS).map(([key, b]) => `<symbol id="q-${key}" viewBox="0 0 100 100">${b}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${queens}<symbol id="a-stuck" viewBox="0 0 100 100">${STUCK}</symbol></svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 女王1つ（color：1 朱・2 白）
export const queenSvg = (color, cls = '') => `<svg class="queen-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#q-${color === 1 ? 'red' : 'white'}"/></svg>`;

// 空きマスに落ちた矢を1つ（遊び方の説明の中の小さな絵）
export const stuckSvg = (cls = '') => `<svg class="queen-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#a-stuck"/></svg>`;

export const COLOR_NAME = { 1: '朱', 2: '白' };

// 飛んでいる矢（原点が矢の真ん中、右向き。盤の SVG の中で使う。長さは1マスほど）
export const FLYING_ARROW = `<g class="fly-arrow"><path d="M-.52 0L.3 0" class="fly-shaft"/><path d="M.28 -.13L.56 0L.28 .13Z" class="fly-head"/><path d="M-.52 0L-.66 -.12M-.52 0L-.66 .12M-.4 0L-.54 -.12M-.4 0L-.54 .12" class="fly-feather"/></g>`;
