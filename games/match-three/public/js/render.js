/**
 * 宝石の絵（SVG）。ゲーム画面も、遊び方の図も、同じ部品で描く
 * 色だけで区別しない：色ごとに形が違う（ルビー＝ひし形・サファイア＝円・エメラルド＝八角形・トパーズ＝三角・アメジスト＝六角形・ダイヤ＝星）
 * 特別な宝石：ラインボム＝矢印（縦に消すか横に消すか）・爆弾＝まわりの光の輪と放射・レインボー＝6 色の玉
 */

import { COLOR_NAMES, GEM_NAMES, SIZE, SPECIAL } from './game.js';

export const PALETTE = [
    { light: '#ff7a8c', dark: '#c4163b', edge: '#7e0a25' },
    { light: '#6db4ff', dark: '#1f56c4', edge: '#10307c' },
    { light: '#58e394', dark: '#0f9a5e', edge: '#07603a' },
    { light: '#ffe86a', dark: '#e3a200', edge: '#8a5f00' },
    { light: '#cf9bff', dark: '#7c38cf', edge: '#4a1c84' },
    { light: '#ffffff', dark: '#a9bbd6', edge: '#5f7396' }
];

// 形（100×100 の中）
const star = (() => {
    const points = [];
    for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 47 : 22;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        points.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(53 + r * Math.sin(a)).toFixed(1)}`);
    }
    return points.join(' ');
})();
const SHAPES = [
    { tag: 'polygon', attrs: 'points="50,5 95,50 50,95 5,50"', facet: '50,5 50,95 M5,50 95,50' },
    { tag: 'circle', attrs: 'cx="50" cy="50" r="43"', facet: '' },
    { tag: 'polygon', attrs: 'points="30,8 70,8 92,30 92,70 70,92 30,92 8,70 8,30"', facet: '' },
    { tag: 'polygon', attrs: 'points="50,7 95,89 5,89"', facet: '' },
    { tag: 'polygon', attrs: 'points="50,5 91,27 91,73 50,95 9,73 9,27"', facet: '' },
    { tag: 'polygon', attrs: `points="${star}"`, facet: '' }
];
// 光の面（形ごとに、うす白の面を 1 つ）
const GLOSS = [
    '<polygon points="50,12 80,42 50,50 20,42" fill="#fff" opacity=".32"/>',
    '<ellipse cx="38" cy="32" rx="19" ry="12" transform="rotate(-30 38 32)" fill="#fff" opacity=".4"/>',
    '<polygon points="32,15 68,15 80,30 20,30" fill="#fff" opacity=".34"/><rect x="28" y="40" width="44" height="20" rx="4" fill="#fff" opacity=".12"/>',
    '<polygon points="50,18 62,42 38,42" fill="#fff" opacity=".4"/>',
    '<polygon points="50,12 82,30 50,48 18,30" fill="#fff" opacity=".34"/>',
    '<polygon points="50,24 57,44 44,44" fill="#fff" opacity=".6"/>'
];

// 特別な宝石の印
const MARK_ROW = '<path d="M17 50h66M31 36 17 50l14 14M69 36l14 14-14 14" fill="none" stroke="#2a1d3a" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 50h66M31 36 17 50l14 14M69 36l14 14-14 14" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
const MARK_COL = '<path d="M50 17v66M36 31l14-14 14 14M36 69l14 14 14-14" fill="none" stroke="#2a1d3a" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="M50 17v66M36 31l14-14 14 14M36 69l14 14 14-14" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
const BURST = (() => {
    const points = [];
    for (let i = 0; i < 16; i++) {
        const r = i % 2 === 0 ? 26 : 11;
        const a = (i * Math.PI) / 8;
        points.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
    }
    return points.join(' ');
})();
const MARK_BOMB = `<circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="9 6" class="bomb-ring"/><polygon points="${BURST}" fill="#2a1d3a" opacity=".7" transform="translate(0 2)"/><polygon points="${BURST}" fill="#fff" stroke="#ffcf6a" stroke-width="2.5"/>`;

function rainbowOrb() {
    const slices = [];
    for (let i = 0; i < 6; i++) {
        const a0 = -Math.PI / 2 + (i * Math.PI) / 3;
        const a1 = a0 + Math.PI / 3;
        const x0 = (50 + 44 * Math.cos(a0)).toFixed(1);
        const y0 = (50 + 44 * Math.sin(a0)).toFixed(1);
        const x1 = (50 + 44 * Math.cos(a1)).toFixed(1);
        const y1 = (50 + 44 * Math.sin(a1)).toFixed(1);
        slices.push(`<path d="M50 50L${x0} ${y0}A44 44 0 0 1 ${x1} ${y1}Z" fill="${PALETTE[i].light}"/>`);
    }
    return `${slices.join('')}<circle cx="50" cy="50" r="44" fill="none" stroke="#fff" stroke-width="5"/><circle cx="50" cy="50" r="15" fill="#fff"/><polygon points="${BURST}" fill="#2a1d3a" opacity=".85" transform="scale(.6) translate(33 33)"/>`;
}

// 宝石 1 つの中身（viewBox 0 0 100 100）。c は色（-1 がレインボー）、s は特別な宝石
export function gemInner(c, s = SPECIAL.NONE) {
    if (s === SPECIAL.RAINBOW) return `<g class="g-rainbow">${rainbowOrb()}</g>`;
    const shape = SHAPES[c];
    const body = `<${shape.tag} ${shape.attrs} fill="url(#gem-grad-${c})" stroke="${PALETTE[c].edge}" stroke-width="5" stroke-linejoin="round"/>`;
    let mark = '';
    if (s === SPECIAL.ROW) mark = MARK_ROW;
    else if (s === SPECIAL.COL) mark = MARK_COL;
    else if (s === SPECIAL.BOMB) mark = MARK_BOMB;
    return `${body}${GLOSS[c]}${mark}`;
}

export function gemSvg(c, s = SPECIAL.NONE) {
    return `<svg class="gem-svg" viewBox="0 0 100 100" aria-hidden="true">${gemInner(c, s)}</svg>`;
}

// 名前（読み上げ・title 用）
export function gemLabel(c, s = SPECIAL.NONE) {
    if (s === SPECIAL.RAINBOW) return 'レインボー';
    const name = `${COLOR_NAMES[c]}の${GEM_NAMES[c]}`;
    if (s === SPECIAL.ROW) return `${name}（横ラインボム）`;
    if (s === SPECIAL.COL) return `${name}（縦ラインボム）`;
    if (s === SPECIAL.BOMB) return `${name}（爆弾）`;
    return name;
}

// グラデーションの定義（ページに 1 回だけ入れる。gem-grad-0〜5）
export function gradientDefs() {
    return `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${PALETTE.map((p, i) => `<linearGradient id="gem-grad-${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.light}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>`).join('')}</defs></svg>`;
}

// 盤の幅（セルの大きさ × 8）を、使える広さから決める
export function fitCell(width, height) {
    return Math.max(24, Math.floor(Math.min(width, height) / SIZE));
}
