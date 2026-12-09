/**
 * 遊び方の図：盤と同じ部品（.art-board の床・溝・壁・道筋、robotBody・targetMark・titleArt）で、盤の一部の場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：slide / block / solve / kinds / race
 */

import { robotBody, targetMark, targetIcon, robotIcon, titleArt, COLORS, UNIT } from './render.js';
import { VORTEX, SILVER } from './board.js';

const RED = 0, BLUE = 1, GREEN = 2, YELLOW = 3;
// render.js の TINTS と同じ（目標のマスの下地）
const TINTS = ['#f6d6da', '#d5e3f7', '#d3efe0', '#f8e7bf', '#e3e6ea'];

// 盤の一部（cols × rows マス）。walls：壁の path（盤の座標。1マス = UNIT）、robots：[色, x, y]、ghosts：元の位置 [色, x, y]、trail：[色, x1, y1, x2, y2]、targets：[id, x, y]
function mini(cols, rows, { walls = '', robots = [], ghosts = [], trail = [], targets = [] }) {
    const u = UNIT, W = cols * u, H = rows * u;
    const c = (v) => v * u + u / 2;
    const grid = [];
    for (let i = 1; i < cols; i++) grid.push(`M${i * u} 0V${H}`);
    for (let i = 1; i < rows; i++) grid.push(`M0 ${i * u}H${W}`);
    return `<svg viewBox="-2 -2 ${W + 4} ${H + 4}" width="${(W + 4) * 3}" height="${(H + 4) * 3}" class="art-board pic-board" aria-hidden="true">
        <rect x="-1" y="-1" width="${W + 2}" height="${H + 2}" rx="2" class="frame"/>
        <rect x="0" y="0" width="${W}" height="${H}" class="floor"/>
        <path d="${grid.join('')}" class="grid"/>
        ${targets.map(([id, x, y]) => `<g transform="translate(${c(x)} ${c(y)})"><rect x="-4.4" y="-4.4" width="8.8" height="8.8" rx="1.6" fill="${id === VORTEX ? '#ece4f6' : TINTS[Math.floor(id / 4)]}"/>${targetMark(id)}</g>`).join('')}
        ${walls ? `<path d="${walls}" class="walls"/>` : ''}
        ${trail.map(([r, x1, y1, x2, y2]) => `<line x1="${c(x1)}" y1="${c(y1)}" x2="${c(x2)}" y2="${c(y2)}" stroke="${COLORS[r]}" class="trail"/>`).join('')}
        ${ghosts.map(([r, x, y]) => `<circle cx="${c(x)}" cy="${c(y)}" r="3.3" fill="none" stroke="${COLORS[r]}" stroke-width=".8" stroke-dasharray="1.2 1" opacity=".75"/>`).join('')}
        ${robots.map(([r, x, y]) => `<g transform="translate(${c(x)} ${c(y)})">${robotBody(r)}</g>`).join('')}
        <rect x="0" y="0" width="${W}" height="${H}" class="outer"/>
    </svg>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // 壁に当たるまで滑る（途中では止まれない）
    slide: () => `<div class="pic">${panel(mini(6, 2, { walls: 'M50 0V10', ghosts: [[RED, 0, 0]], trail: [[RED, 0, 0, 4, 0]], robots: [[RED, 4, 0]] }))}${caption([
        '右へ動かすと、<b>壁に当たるまで</b>滑る',
        '途中のマスでは止まれない'
    ])}</div>`,

    // ほかのロボットの手前でも止まる
    block: () => `<div class="pic">${panel(mini(6, 2, { ghosts: [[BLUE, 0, 1]], trail: [[BLUE, 0, 1, 3, 1]], robots: [[BLUE, 3, 1], [GREEN, 4, 1]] }))}${caption([
        'ほかのロボットの<b>手前</b>で止まる',
        '先に動かして、壁代わりにしてもよい'
    ])}</div>`,

    // 手順の例：青を 右 → 下 → 左 の3手で、青の目標へ
    solve: () => `<div class="pic">${panel(titleArt().replace('class="art-board"', 'class="art-board pic-board" width="140" height="140" aria-hidden="true"'))}${caption([
        '青を 右 → 下 → 左 の<b>3手</b>で、青の目標に止める'
    ])}</div>`,

    // 渦の目標と銀のロボット
    kinds: () => `<div class="pic">${panel(`<span class="pic-labeled">${targetIcon(VORTEX, 'pic-icon')}<span class="pic-note">渦</span></span><span class="pic-labeled">${robotIcon(SILVER, 'pic-icon')}<span class="pic-note">銀</span></span>`, ' pic-dark')}${caption([
        '<b>渦</b>の目標は、どのロボットで止めてもよい',
        '<b>銀</b>のロボットは目標を持たない、じゃま役'
    ])}</div>`,

    // 早解きの流れ：宣言 → 60秒の砂時計 → 少ない手数から実演
    race: () => `<div class="pic">${panel(`<span class="pic-step"><b>5</b>手と宣言</span>${arrow}<span class="pic-step">60秒の砂時計</span>${arrow}<span class="pic-step">少ない手数から実演</span>`, ' pic-flow')}${caption([
        `実演が宣言の手数以内なら、目標のチップ ${targetIcon(YELLOW * 4, 'pic-chip')} を1枚`
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
