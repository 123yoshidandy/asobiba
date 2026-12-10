/**
 * 絵（すべて自作の SVG と CSS）
 * 盤は木の台に彫った穴。種は色違いのガラス玉で、CSS のグラデーションで描く
 * 穴とストアの種は、ひまわりの種のような渦巻きの並びで置く。種が増えても、すでにある種の位置は動かない
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs></defs>${lines}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const GOLDEN = 2.399963;
// 描く種の数の上限（これより多いときは、数字で示す）
export const PIT_SEEDS = 14;
export const STORE_SEEDS = 30;

// n 番目の種の位置（箱の中の％。穴は円、ストアは縦長の楕円。ストアは横に寝かせるとき x と y を入れ替える）
const spot = (n, kind) => {
    const angle = n * GOLDEN + (kind === 'store' ? 0.6 : 0);
    const root = Math.sqrt(n + 0.5);
    if (kind === 'store') return { x: 50 + 6.4 * root * Math.cos(angle), y: 50 + 5.6 * root * Math.sin(angle) };
    return { x: 50 + 10 * root * Math.cos(angle), y: 50 + 10 * root * Math.sin(angle) };
};

// 種の見た目は5色。穴ごとに少しずらして、同じ色が並ばないようにする
export function seedsHtml(count, kind = 'pit', salt = 0) {
    const max = kind === 'store' ? STORE_SEEDS : PIT_SEEDS;
    let html = '';
    for (let n = 0; n < Math.min(count, max); n++) {
        const { x, y } = spot(n, kind);
        html += `<i class="seed" data-h="${(n * 2 + salt) % 5}" style="--x:${x.toFixed(1)}%;--y:${y.toFixed(1)}%"></i>`;
    }
    return html;
}

export const SIDE_NAME = { 0: '下', 1: '上' };
