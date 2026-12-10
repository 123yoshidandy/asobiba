/**
 * 円盤とチップの絵（自作の SVG と HTML）
 * 円盤は、中心から見て上が 0、時計回りに POCKETS の順にポケットが並ぶ。玉は、円盤の外の溝から、ポケットへ落ちる
 * 角度は、上から時計回りの度数（0〜360）
 */

import { POCKETS, colorOf } from './game.js';

export const STEP = 360 / POCKETS.length;
// 半径（viewBox は -110〜110）
export const RADIUS = { rim: 108, track: 100, trackIn: 87, pocket: 86, pocketIn: 62, label: 69, hub: 19 };
export const BALL = { r: 4.2, track: 93, pocket: 78 };

const f = (n) => Number(n.toFixed(2));
export const polar = (r, deg) => {
    const a = (deg - 90) * Math.PI / 180;
    return [f(r * Math.cos(a)), f(r * Math.sin(a))];
};
export const pocketAngle = (number) => POCKETS.indexOf(number) * STEP;

function wedge(r1, r2, a0, a1) {
    const [x0, y0] = polar(r2, a0);
    const [x1, y1] = polar(r2, a1);
    const [x2, y2] = polar(r1, a1);
    const [x3, y3] = polar(r1, a0);
    return `M${x0} ${y0}A${r2} ${r2} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r1} ${r1} 0 0 0 ${x3} ${y3}Z`;
}

const FILL = { green: '#1f8a4c', red: '#c4313f', black: '#1b1f24' };

// 円盤（回る部分）の中身：ポケットと番号、内側のすり鉢、ハブ
function rotorHtml() {
    const pockets = POCKETS.map((n, i) => {
        const a = i * STEP;
        const [tx, ty] = polar(RADIUS.label, a);
        return `<path d="${wedge(RADIUS.pocketIn, RADIUS.pocket, a - STEP / 2, a + STEP / 2)}" fill="${FILL[colorOf(n)]}" stroke="#d8b25a" stroke-width=".7"/>`
            + `<text x="${tx}" y="${ty}" transform="rotate(${f(a)} ${tx} ${ty})" text-anchor="middle" dominant-baseline="central" class="w-num">${n}</text>`;
    }).join('');
    const spokes = [0, 90, 180, 270].map(a => {
        const [x, y] = polar(RADIUS.pocketIn - 2, a);
        return `<path d="M0 0L${x} ${y}" stroke="#e8c870" stroke-width="2.4" stroke-linecap="round"/>`;
    }).join('');
    return `${pockets}<circle r="${RADIUS.pocketIn}" fill="url(#w-cone)"/>${spokes}`
        + `<circle r="${RADIUS.hub}" fill="url(#w-hub)" stroke="#8a6a24" stroke-width="1.2"/><circle r="5" fill="#f4dc9a"/>`;
}

// 円盤の絵が使う色の定義。ページに一度だけ入れる（同じ id を何度も入れると、隠れた画面のほうを見に行って、塗れないことがあるため）
export const symbolsSvg = () => '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>'
        + '<radialGradient id="w-cone" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#6b4a1f"/><stop offset=".7" stop-color="#3a2810"/><stop offset="1" stop-color="#241808"/></radialGradient>'
        + '<radialGradient id="w-hub" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff0b8"/><stop offset="1" stop-color="#b8892f"/></radialGradient>'
        + '<radialGradient id="w-wood" cx="50%" cy="50%" r="50%"><stop offset=".86" stop-color="#7a4a22"/><stop offset=".96" stop-color="#5a3216"/><stop offset="1" stop-color="#2a1608"/></radialGradient>'
        + '<radialGradient id="w-ball" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#bdbfb8"/></radialGradient>'
        + '</defs></svg>';

// 円盤の絵。ball に目を渡すと、その目のポケットに玉が入った絵になる（静止画）
export function wheelSvg({ ball = null, cls = 'wheel-svg' } = {}) {
    const [bx, by] = ball === null ? [0, 0] : polar(BALL.pocket, pocketAngle(ball));
    return `<svg class="${cls}" viewBox="-110 -110 220 220" role="img" aria-label="ルーレットの円盤">`
        + `<circle r="${RADIUS.rim}" fill="url(#w-wood)"/>`
        + `<circle r="${RADIUS.track}" fill="#102418" stroke="#d8b25a" stroke-width="1"/>`
        + `<circle r="${(RADIUS.track + RADIUS.trackIn) / 2}" fill="none" stroke="#1d3d2c" stroke-width="${RADIUS.track - RADIUS.trackIn - 3}"/>`
        + `<g class="w-rotor">${rotorHtml()}<g class="w-ball" ${ball === null ? 'hidden' : ''}><circle cx="${bx}" cy="${by}" r="${BALL.r}" fill="url(#w-ball)" stroke="rgba(0,0,0,.4)" stroke-width=".5"/></g></g>`
        + '</svg>';
}

// 目の札（色つきの丸に番号。履歴と結果に使う）
export const numberHtml = (n, cls = '') => `<span class="num ${colorOf(n)} ${cls}" role="img" aria-label="${n}、${{ green: '緑', red: '赤', black: '黒' }[colorOf(n)]}">${n}</span>`;

// チップ（額を書いた丸）。色は額ごとに決める
export const chipHtml = (value, cls = '') => `<span class="chip c${value} ${cls}" aria-hidden="true"><b>${value}</b></span>`;

// タイトルの絵：円盤と、チップの山
export function titleArtHtml() {
    return `${wheelSvg({ ball: 17, cls: 'wheel-svg title-wheel' })}${chipHtml(100, 'art-chip a1')}${chipHtml(50, 'art-chip a2')}${chipHtml(500, 'art-chip a3')}`;
}
