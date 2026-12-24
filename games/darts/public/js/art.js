/**
 * ダーツボードの絵（SVG）。画面の大きなボード・拡大の照準・遊び方の図・タイトルの絵で、同じ部品を使う
 * 色だけで区別しない：数字の文字と、リングの形（ダブルは外側の太い線、トリプルは点線の線、ブルは中央の丸）でも見分けられる
 * 座標は board.js と同じ（中心が原点の mm）。viewBox は -200〜200
 */

import {
    ORDER, R_BULL, R_OUTER_BULL, R_TRIPLE_IN, R_TRIPLE_OUT, R_DOUBLE_IN, R_DOUBLE_OUT, R_NUMBERS, SEGMENT_DEG
} from './board.js';

const NS = 'http://www.w3.org/2000/svg';
const f = (n) => Math.round(n * 100) / 100;
const rad = (deg) => deg * Math.PI / 180;
// 真上を 0 度として時計回りの角度 deg・半径 r の点
const pt = (deg, r) => `${f(Math.sin(rad(deg)) * r)} ${f(-Math.cos(rad(deg)) * r)}`;

// 環の一部（角度 a0〜a1、半径 r0〜r1）のパス
function sector(a0, a1, r0, r1) {
    return `M${pt(a0, r1)}A${r1} ${r1} 0 0 1 ${pt(a1, r1)}L${pt(a1, r0)}A${r0} ${r0} 0 0 0 ${pt(a0, r0)}Z`;
}

let cachedInner = null;

// ボードの中身（<svg> の内側の文字列）。何度呼んでも同じ
export function boardInner() {
    if (cachedInner) return cachedInner;
    const parts = [];
    parts.push('<circle class="b-back" r="199"/>');
    for (let i = 0; i < 20; i++) {
        const a0 = i * SEGMENT_DEG - SEGMENT_DEG / 2;
        const a1 = a0 + SEGMENT_DEG;
        const dark = i % 2 === 0;
        const plain = dark ? 'b-dark' : 'b-light';
        const ring = dark ? 'b-red' : 'b-green';
        parts.push(`<path class="${plain}" d="${sector(a0, a1, R_OUTER_BULL, R_TRIPLE_IN)}"/>`);
        parts.push(`<path class="${ring}" d="${sector(a0, a1, R_TRIPLE_IN, R_TRIPLE_OUT)}"/>`);
        parts.push(`<path class="${plain}" d="${sector(a0, a1, R_TRIPLE_OUT, R_DOUBLE_IN)}"/>`);
        parts.push(`<path class="${ring}" d="${sector(a0, a1, R_DOUBLE_IN, R_DOUBLE_OUT)}"/>`);
    }
    // ワイヤー（区切りの線）
    for (let i = 0; i < 20; i++) {
        const a = i * SEGMENT_DEG - SEGMENT_DEG / 2;
        parts.push(`<path class="b-wire" d="M${pt(a, R_OUTER_BULL)}L${pt(a, R_DOUBLE_OUT)}"/>`);
    }
    for (const r of [R_OUTER_BULL, R_TRIPLE_IN, R_TRIPLE_OUT, R_DOUBLE_IN]) parts.push(`<circle class="b-wire" r="${r}"/>`);
    parts.push(`<circle class="b-wire b-wire-edge" r="${R_DOUBLE_OUT}"/>`);
    // トリプルは点線の線、ダブルは外側の太い線で、色がなくても見分けられる
    parts.push(`<circle class="b-triple-line" r="${(R_TRIPLE_IN + R_TRIPLE_OUT) / 2}"/>`);
    parts.push(`<circle class="b-double-line" r="${R_DOUBLE_OUT - 1.4}"/>`);
    // ブル：外側は緑の円、内側は赤の小さな円（中に点）
    parts.push(`<circle class="b-green" r="${R_OUTER_BULL}"/><circle class="b-wire" r="${R_OUTER_BULL}"/>`);
    parts.push(`<circle class="b-red" r="${R_BULL}"/><circle class="b-wire" r="${R_BULL}"/><circle class="b-bull-dot" r="1.6"/>`);
    // 数字
    for (let i = 0; i < 20; i++) {
        const a = i * SEGMENT_DEG;
        const [x, y] = pt(a, R_NUMBERS).split(' ');
        parts.push(`<text class="b-num" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${ORDER[i]}</text>`);
    }
    cachedInner = parts.join('');
    return cachedInner;
}

// ボードの SVG を作る（クラスは style.css）。viewBox を渡せば、拡大して切り取れる
export function boardSvg({ viewBox = '-200 -200 400 400', label = true } = {}) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    if (label) svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'ダーツボード');
    svg.classList.add('board');
    svg.innerHTML = boardInner();
    return svg;
}

// 刺さったダーツ（先端が (x, y)。棒は右下へ伸びる）。席ごとに羽の形を変える（色だけで区別しない）
const FLIGHTS = [
    'M9 12L21 7L19 21Z',        // 三角
    'M9 12L20 8L22 12L20 18Z',  // ひし形
    'M9 12L18 6L22 14L16 20Z',  // 四角
    'M9 12L17 7L23 11L23 17L17 21Z'  // 五角
];
export function dartMarkup(x, y, seat = 0, { old = false, fresh = false } = {}) {
    const flight = FLIGHTS[seat % FLIGHTS.length];
    return `<g class="dart seat${seat % 4}${old ? ' old' : ''}" transform="translate(${f(x)} ${f(y)})"><g class="${fresh ? 'dart-fly' : ''}">`
        + `<path class="dart-shaft" d="M0 0L11 13"/><path class="dart-flight" d="${flight}"/><circle class="dart-tip" r="2.1"/></g></g>`;
}

// 狙う数字（シャンハイ）の扇形
export function targetMarkup(number) {
    const a0 = ORDER.indexOf(number) * SEGMENT_DEG - SEGMENT_DEG / 2;
    return `<path class="target-sector" d="${sector(a0, a0 + SEGMENT_DEG, R_OUTER_BULL, R_DOUBLE_OUT)}"/>`;
}

// 照準（十字と、ばらつきの円）。spread が 0 以下なら円は描かない
export function aimMarkup(x, y, spread) {
    const circle = spread > 0 ? `<circle class="aim-circle" cx="${f(x)}" cy="${f(y)}" r="${f(spread)}"/>` : '';
    return `${circle}<path class="aim-cross" d="M${f(x - 12)} ${f(y)}H${f(x + 12)}M${f(x)} ${f(y - 12)}V${f(y + 12)}"/>`
        + `<circle class="aim-dot" cx="${f(x)}" cy="${f(y)}" r="1.8"/>`;
}

// 席の印（色だけで区別しないための記号）
export const SEAT_MARKS = ['●', '■', '▲', '◆'];
