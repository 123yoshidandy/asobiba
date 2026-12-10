/**
 * 絵（すべて自作の SVG）
 * 印は、朱の「×」（先手）と、藍の「○」（後手）。色だけで区別しないよう、形も違えてある
 * 印の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 印（viewBox 0 0 100 100）。朱の×：太い2本の線に、中に明るい細い線。藍の○：太い輪に、内側に明るい細い輪
const MARKS = {
    x: `<path d="M23 23L77 77M77 23L23 77" fill="none" stroke="#a3281a" stroke-width="19" stroke-linecap="round"/>
        <path d="M23 23L77 77M77 23L23 77" fill="none" stroke="#e5502f" stroke-width="13" stroke-linecap="round"/>
        <path d="M23 23L77 77M77 23L23 77" fill="none" stroke="#ff9a78" stroke-width="3" stroke-linecap="round" stroke-opacity=".7"/>`,
    o: `<circle cx="50" cy="50" r="28" fill="none" stroke="#0f3d86" stroke-width="19"/>
        <circle cx="50" cy="50" r="28" fill="none" stroke="#2f7fe0" stroke-width="13"/>
        <circle cx="50" cy="50" r="28" fill="none" stroke="#9fcbff" stroke-width="3" stroke-opacity=".7"/>`
};

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const marks = Object.entries(MARKS).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs></defs>${lines}${marks}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 印1つ（mark：1 朱の×・2 藍の○）
export const markSvg = (mark, cls = '') => `<svg class="mark-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${mark === 1 ? 'x' : 'o'}"/></svg>`;

export const MARK_NAME = { 1: '朱', 2: '藍' };
export const MARK_SHAPE = { 1: '×', 2: '○' };
