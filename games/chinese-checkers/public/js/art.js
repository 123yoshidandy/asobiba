/**
 * 絵（すべて自作の SVG）
 * 駒は6色の丸いビー玉。色だけで区別しないよう、色ごとに違う印（輪・四角・三角・点・ひし形・十字）を入れる
 * 色は、持ち主の陣（角の番号 0〜5）で決まる：0 赤・1 黄・2 緑・3 青・4 紫・5 白
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 色：main 本体・light 光の当たる側・dark ふち・印の色
export const PEG_COLORS = [
    { name: '赤', main: '#e0453a', light: '#ff9a8e', dark: '#8f1c14', mark: '#7a1710' },
    { name: '黄', main: '#f0c020', light: '#fff0a0', dark: '#9a7a08', mark: '#7a5c00' },
    { name: '緑', main: '#32a852', light: '#8fe0a2', dark: '#13692b', mark: '#0e4d20' },
    { name: '青', main: '#3a7fe8', light: '#9ec4ff', dark: '#173f91', mark: '#0f2f73' },
    { name: '紫', main: '#9a55d8', light: '#d4a8ff', dark: '#58288f', mark: '#40196b' },
    { name: '白', main: '#ece6d6', light: '#ffffff', dark: '#8d8570', mark: '#6b6451' }
];

// 色ごとの印（viewBox 0 0 100 100、中心 50,50）
const MARKS = [
    (c) => `<circle cx="50" cy="50" r="24" fill="none" stroke="${c}" stroke-width="9"/>`,
    (c) => `<rect x="35" y="35" width="30" height="30" rx="4" fill="${c}"/>`,
    (c) => `<polygon points="50,30 71,66 29,66" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>`,
    (c) => `<circle cx="50" cy="50" r="13" fill="${c}"/>`,
    (c) => `<polygon points="50,27 73,50 50,73 27,50" fill="${c}" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>`,
    (c) => `<path d="M50 30v40M30 50h40" stroke="${c}" stroke-width="10" stroke-linecap="round"/>`
];

const pegBody = (i) => {
    const c = PEG_COLORS[i];
    return `<circle cx="50" cy="50" r="46" fill="url(#g-${i})"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="${c.dark}" stroke-width="3"/>
        ${MARKS[i](c.mark)}
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".42" transform="rotate(-28 36 26)"/>`;
};

const DEFS = PEG_COLORS.map((c, i) => `<radialGradient id="g-${i}" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="${c.light}"/><stop offset=".55" stop-color="${c.main}"/><stop offset="1" stop-color="${c.dark}"/></radialGradient>`).join('');

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pegs = PEG_COLORS.map((_, i) => `<symbol id="d-${i}" viewBox="0 0 100 100">${pegBody(i)}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pegs}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（corner：持ち主の陣 0〜5）
export const pegSvg = (corner, cls = '') => `<svg class="stone-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${corner}"/></svg>`;

export const COLOR_NAME = PEG_COLORS.map(c => c.name);
