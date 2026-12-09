/**
 * ジグソーパズルの絵（SVG で描く。400×300）と、ピースの描画部品
 *
 * 絵はすべて、このファイルのコードで描く（写真や画像ファイルは使わない）。乱数はシード付きで、いつも同じ絵になる
 * 絵の中の id（グラデーションなど）は、prefix を付けて、同じ画面に何枚あっても重ならないようにする
 */

import { createRandom } from './random.js';
import { createCut, piecePath, pieceBox, PIC_W, PIC_H } from './shape.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const f = (n) => Math.round(n * 10) / 10;
const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const range = (rand, a, b) => a + rand() * (b - a);

const gradient = (id, stops, { x1 = 0, y1 = 0, x2 = 0, y2 = 1 } = {}) =>
    `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

const cloud = (x, y, s, fill = '#fff', opacity = 1) =>
    `<g fill="${fill}" opacity="${opacity}"><ellipse cx="${x}" cy="${y}" rx="${28 * s}" ry="${9 * s}"/><circle cx="${x - 10 * s}" cy="${y - 7 * s}" r="${11 * s}"/><circle cx="${x + 8 * s}" cy="${y - 10 * s}" r="${13 * s}"/></g>`;

const bird = (x, y, s, color = '#2a1a3a') => `<path d="M${x - 7 * s} ${y}Q${x - 3.5 * s} ${y - 6 * s} ${x} ${y}Q${x + 3.5 * s} ${y - 6 * s} ${x + 7 * s} ${y}" fill="none" stroke="${color}" stroke-width="${1.6 * s}" stroke-linecap="round"/>`;

const star = (x, y, r, fill) => `<path d="M${x} ${y - r}L${f(x + r * 0.3)} ${f(y - r * 0.3)}L${x + r} ${y}L${f(x + r * 0.3)} ${f(y + r * 0.3)}L${x} ${y + r}L${f(x - r * 0.3)} ${f(y + r * 0.3)}L${x - r} ${y}L${f(x - r * 0.3)} ${f(y - r * 0.3)}Z" fill="${fill}"/>`;

const pine = (x, y, h, fill, trunk = '#4a3020') => {
    const w = h * 0.42;
    return `<rect x="${f(x - h * 0.04)}" y="${f(y - h * 0.18)}" width="${f(h * 0.08)}" height="${f(h * 0.18)}" fill="${trunk}"/>`
        + `<path d="M${x} ${f(y - h)}L${f(x + w * 0.6)} ${f(y - h * 0.5)}L${f(x + w * 0.3)} ${f(y - h * 0.5)}L${f(x + w)} ${f(y - h * 0.15)}L${f(x - w)} ${f(y - h * 0.15)}L${f(x - w * 0.3)} ${f(y - h * 0.5)}L${f(x - w * 0.6)} ${f(y - h * 0.5)}Z" fill="${fill}"/>`;
};

const fish = (x, y, s, body, fin, dir = 1) => {
    const d = dir;
    return `<g transform="translate(${x} ${y}) scale(${d * s} ${s})">`
        + `<path d="M-22 0L-34 -11L-34 11Z" fill="${fin}"/>`
        + `<ellipse cx="0" cy="0" rx="24" ry="14" fill="${body}"/>`
        + `<path d="M-6 -13Q2 -24 12 -11Z" fill="${fin}"/>`
        + `<path d="M-4 -13Q-9 0 -4 13M5 -13Q0 0 5 13" fill="none" stroke="${fin}" stroke-width="3" opacity=".7"/>`
        + `<circle cx="14" cy="-3" r="4" fill="#fff"/><circle cx="15" cy="-3" r="2" fill="#1a1a2e"/></g>`;
};

const flower = (x, y, r, petal, center) => {
    const petals = [0, 1, 2, 3, 4].map(i => {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        return `<circle cx="${f(x + Math.cos(a) * r)}" cy="${f(y + Math.sin(a) * r)}" r="${f(r * 0.78)}"/>`;
    }).join('');
    return `<g fill="${petal}">${petals}</g><circle cx="${x}" cy="${y}" r="${f(r * 0.55)}" fill="${center}"/>`;
};

const leaf = (x, y, s, rot, fill) => `<path transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" d="M0 -10C6 -10 9 -4 6 0C9 2 8 8 3 8L0 14L-3 8C-8 8-9 2-6 0C-9 -4-6 -10 0 -10Z" fill="${fill}"/>`;

// 1 夕焼けの海
function sunsetSea(p) {
    const rand = createRandom(11);
    const clouds = [0, 1, 2, 3, 4].map(i => `<rect x="${f(range(rand, 10, 300))}" y="${40 + i * 21}" width="${f(range(rand, 60, 130))}" height="${f(range(rand, 5, 9))}" rx="4" fill="${pick(rand, ['#ff9a8a', '#c0488a', '#ffb27a'])}" opacity=".65"/>`).join('');
    const glitter = Array.from({ length: 9 }, (_, i) => `<rect x="${f(200 - (46 - i * 4) / 2)}" y="${174 + i * 12}" width="${46 - i * 4}" height="4" rx="2" fill="#ffe08a" opacity="${f(0.95 - i * 0.07)}"/>`).join('');
    const waves = Array.from({ length: 16 }, () => {
        const x = range(rand, 0, 380);
        const y = range(rand, 185, 292);
        return `<path d="M${f(x)} ${f(y)}q10 -5 20 0t20 0" fill="none" stroke="${pick(rand, ['#5a2a7a', '#ff9a52', '#3a2a7a'])}" stroke-width="2" opacity=".6" stroke-linecap="round"/>`;
    }).join('');
    return `<defs>${gradient(p + 'sky', [[0, '#2b1b5e'], [0.35, '#8a2f7a'], [0.7, '#f0603a'], [1, '#ffb347']])}${gradient(p + 'sea', [[0, '#ff9a52'], [0.35, '#b24a7a'], [1, '#2a2468']])}`
        + `<radialGradient id="${p}sun"><stop offset="0" stop-color="#fffbd0"/><stop offset="0.7" stop-color="#ffd25a"/><stop offset="1" stop-color="#ff9a3a"/></radialGradient></defs>`
        + `<rect width="400" height="172" fill="url(#${p}sky)"/>${clouds}`
        + `<circle cx="200" cy="168" r="50" fill="#ffb86a" opacity=".4"/><circle cx="200" cy="168" r="40" fill="url(#${p}sun)"/>`
        + `<rect y="172" width="400" height="128" fill="url(#${p}sea)"/>${glitter}${waves}`
        + `<path d="M0 172Q30 150 70 160Q90 140 120 172Z" fill="#2a1740"/><path d="M52 158L50 126M50 126q-14 -2 -22 6M50 126q10 -10 22 -4M50 126q-4 -12 -16 -14M50 126q8 -12 18 -10" fill="none" stroke="#2a1740" stroke-width="3" stroke-linecap="round"/>`
        + `<g transform="translate(300 214)"><path d="M-26 0H26L18 12H-18Z" fill="#6a2a2a"/><path d="M0 -4V-52L22 -8Z" fill="#fff4dc"/><path d="M-3 -4V-40L-20 -8Z" fill="#e8503a"/><rect x="-1" y="-56" width="2" height="54" fill="#3a1a1a"/></g>`
        + bird(110, 60, 1.2) + bird(140, 48, 0.9) + bird(300, 80, 1) + bird(330, 66, 0.8);
}

// 2 山と湖
function mountainLake(p) {
    const rand = createRandom(22);
    let trees = '';
    for (let x = 4; x < 400; x += 11) trees += pine(x + range(rand, -3, 3), range(rand, 186, 196), range(rand, 22, 38), pick(rand, ['#1f6b45', '#2a8a57', '#17583a']));
    const ripples = Array.from({ length: 14 }, () => {
        const x = range(rand, 0, 370);
        const y = range(rand, 215, 290);
        return `<path d="M${f(x)} ${f(y)}h${f(range(rand, 14, 34))}" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="${f(range(rand, 0.25, 0.55))}"/>`;
    }).join('');
    const mountains = `<path d="M-10 190L70 100L110 140L160 80L250 190Z" fill="#5a79b0"/><path d="M160 80L135 112L150 106L162 120L174 104L186 112Z" fill="#fff"/><path d="M70 100L52 122L64 118L72 128L82 116L90 122Z" fill="#fff"/>`
        + `<path d="M180 190L270 90L330 150L360 120L420 190Z" fill="#3f5f98"/><path d="M270 90L248 116L262 110L272 124L284 108L296 116Z" fill="#fff"/>`;
    return `<defs>${gradient(p + 'sky', [[0, '#5bb8ff'], [1, '#e2f5ff']])}${gradient(p + 'lake', [[0, '#3aa8d8'], [1, '#15507a']])}</defs>`
        + `<rect width="400" height="200" fill="url(#${p}sky)"/><circle cx="330" cy="50" r="24" fill="#fff6c0"/><circle cx="330" cy="50" r="17" fill="#ffe680"/>${cloud(80, 40, 1)}${cloud(215, 62, 0.8)}`
        + mountains + `<rect y="186" width="400" height="16" fill="#1f6b45"/>${trees}`
        + `<rect y="196" width="400" height="104" fill="url(#${p}lake)"/>`
        + `<g opacity=".38" transform="translate(0 392) scale(1 -1)">${'<path d="M-10 190L70 100L110 140L160 80L250 190Z" fill="#5a79b0"/><path d="M180 190L270 90L330 150L360 120L420 190Z" fill="#3f5f98"/>'}</g>`
        + `<rect y="196" width="400" height="104" fill="url(#${p}lake)" opacity=".55"/>${ripples}`
        + `<path d="M0 300V268Q60 252 130 276Q190 262 240 300Z" fill="#3d7a3a"/><path d="M270 300Q330 262 400 270V300Z" fill="#2f6a30"/>`
        + `<g transform="translate(34 258)"><rect x="-18" y="-16" width="36" height="22" fill="#e8c88a"/><path d="M-24 -16L0 -34L24 -16Z" fill="#c8422a"/><rect x="-4" y="-6" width="9" height="12" fill="#6a3a1a"/><rect x="8" y="-12" width="7" height="7" fill="#7ac8ff"/></g>`
        + bird(180, 70, 1, '#3a4a6a') + bird(200, 58, 0.8, '#3a4a6a');
}

// 3 町並み
function town(p) {
    const rand = createRandom(33);
    const colors = ['#e86a5a', '#f2b04a', '#5aa9e6', '#7bc47f', '#c78be0', '#f58fb0', '#f0d86a'];
    let x = -6;
    let buildings = '';
    while (x < 400) {
        const w = range(rand, 44, 66);
        const h = range(rand, 86, 168);
        const color = pick(rand, colors);
        const y = 248 - h;
        const roof = rand();
        const cols = Math.max(2, Math.floor(w / 18));
        const rows = Math.max(2, Math.floor((h - 26) / 24));
        let windows = '';
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
                windows += `<rect x="${f(x + 7 + i * ((w - 14) / cols))}" y="${f(y + 12 + j * 24)}" width="${f((w - 14) / cols - 5)}" height="14" fill="${rand() < 0.55 ? '#fff3b0' : '#3a4a6a'}"/>`;
            }
        }
        buildings += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${color}"/>`
            + (roof < 0.4 ? `<path d="M${f(x - 3)} ${f(y)}L${f(x + w / 2)} ${f(y - 22)}L${f(x + w + 3)} ${f(y)}Z" fill="#7a3a2a"/>` : roof < 0.7 ? `<rect x="${f(x - 2)}" y="${f(y - 6)}" width="${f(w + 4)}" height="6" fill="#4a3a5a"/>` : `<path d="M${f(x + 6)} ${f(y)}Q${f(x + w / 2)} ${f(y - 30)} ${f(x + w - 6)} ${f(y)}Z" fill="#3a8a8a"/>`)
            + windows + `<rect x="${f(x + w / 2 - 6)}" y="${f(248 - 20)}" width="12" height="20" fill="#5a3a2a"/>`;
        x += w + range(rand, 0, 4);
    }
    const trees = [40, 150, 270, 372].map(tx => `<rect x="${tx - 2}" y="226" width="4" height="24" fill="#5a3a2a"/><circle cx="${tx}" cy="220" r="14" fill="#3f9b4a"/><circle cx="${tx - 8}" cy="226" r="9" fill="#4aaa55"/>`).join('');
    return `<defs>${gradient(p + 'sky', [[0, '#ffd9a0'], [1, '#8fd0ff']], { x1: 0, y1: 1, x2: 0, y2: 0 })}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}sky)"/><circle cx="60" cy="50" r="26" fill="#fff0a0"/>${cloud(250, 40, 1.2)}${cloud(150, 90, 0.8)}${buildings}${trees}`
        + `<rect y="248" width="400" height="52" fill="#4a4a5a"/><rect y="248" width="400" height="8" fill="#b8b0a0"/>`
        + Array.from({ length: 8 }, (_, i) => `<rect x="${12 + i * 52}" y="278" width="28" height="5" fill="#f5f0e0"/>`).join('')
        + `<g transform="translate(70 270)"><rect x="-26" y="-14" width="52" height="16" rx="5" fill="#d93f3f"/><path d="M-14 -14L-8 -26H10L18 -14Z" fill="#d93f3f"/><path d="M-10 -15L-6 -23H0V-15ZM3 -15V-23H9L14 -15Z" fill="#bfe8ff"/><circle cx="-14" cy="3" r="6" fill="#222"/><circle cx="14" cy="3" r="6" fill="#222"/></g>`
        + `<g transform="translate(290 268)"><rect x="-44" y="-26" width="88" height="30" rx="6" fill="#f2c230"/><rect x="-38" y="-21" width="16" height="12" fill="#bfe8ff"/><rect x="-16" y="-21" width="16" height="12" fill="#bfe8ff"/><rect x="6" y="-21" width="16" height="12" fill="#bfe8ff"/><rect x="28" y="-21" width="10" height="20" fill="#bfe8ff"/><circle cx="-26" cy="5" r="7" fill="#222"/><circle cx="26" cy="5" r="7" fill="#222"/></g>`;
}

// 4 花畑
function flowerField(p) {
    const rand = createRandom(44);
    const petals = ['#ee6a9b', '#f5d03a', '#ffffff', '#c86be0', '#ff8a3a', '#6aa8ff', '#ff5a5a'];
    const items = Array.from({ length: 78 }, () => ({ x: range(rand, 4, 396), y: range(rand, 168, 292) })).sort((a, b) => a.y - b.y);
    const flowers = items.map(({ x, y }) => {
        const s = 0.55 + ((y - 168) / 124) * 0.9;
        return `<path d="M${f(x)} ${f(y)}q${f(range(rand, -4, 4))} ${f(14 * s)} 0 ${f(26 * s)}" fill="none" stroke="#2f8a3a" stroke-width="${f(1.8 * s)}"/>`
            + flower(f(x), f(y), f(5 * s), pick(rand, petals), pick(rand, ['#f2c230', '#8a4a1a']));
    }).join('');
    return `<defs>${gradient(p + 'sky', [[0, '#7cc8ff'], [1, '#eaf8ff']])}${gradient(p + 'grass', [[0, '#7ac84a'], [1, '#2f8a3a']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}sky)"/><circle cx="320" cy="48" r="30" fill="#fff0a0" opacity=".6"/><circle cx="320" cy="48" r="20" fill="#ffe14a"/>${cloud(90, 50, 1.2)}${cloud(220, 84, 0.9)}`
        + `<path d="M0 170Q80 120 180 150T400 140V300H0Z" fill="#9ad66a"/><path d="M0 190Q110 150 220 176T400 170V300H0Z" fill="url(#${p}grass)"/>${flowers}`
        + `<g transform="translate(120 120)"><ellipse cx="-7" cy="-5" rx="9" ry="6" fill="#ff8ab0" transform="rotate(-30 -7 -5)"/><ellipse cx="7" cy="-5" rx="9" ry="6" fill="#ff8ab0" transform="rotate(30 7 -5)"/><ellipse cx="-5" cy="5" rx="6" ry="4" fill="#ffb8d0"/><ellipse cx="5" cy="5" rx="6" ry="4" fill="#ffb8d0"/><rect x="-1" y="-8" width="2" height="18" rx="1" fill="#4a2a3a"/></g>`
        + `<g transform="translate(300 128)"><ellipse rx="8" ry="6" fill="#f2c230"/><path d="M-3 -5V5M2 -5V5" stroke="#2a2a2a" stroke-width="2.4"/><ellipse cx="-3" cy="-8" rx="6" ry="4" fill="#fff" opacity=".8"/></g>`;
}

// 5 和柄（青海波と日の丸）
function wagara(p) {
    const bands = [
        { y: 150, colors: ['#1c3a6e', '#f4efe0', '#3a6aa8'] },
        { y: 196, colors: ['#b8322a', '#f4efe0', '#e8845a'] },
        { y: 242, colors: ['#1f6a6a', '#f4efe0', '#e8c25a'] }
    ];
    let waves = '';
    bands.forEach((band, b) => {
        for (let row = 0; row < 3; row++) {
            const y = band.y + row * 15;
            for (let i = -1; i < 9; i++) {
                const x = i * 50 + (row % 2) * 25;
                waves += [28, 22, 16, 10].map((r, k) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${band.colors[k % 2]}" stroke="${band.colors[2]}" stroke-width="1.4"/>`).join('');
            }
        }
        if (b < 2) waves += `<rect x="0" y="${band.y + 45}" width="400" height="1" fill="none"/>`;
    });
    const petals = [[40, 40], [90, 90], [340, 36], [300, 110], [150, 30], [370, 90]].map(([x, y], i) => `<g transform="translate(${x} ${y}) rotate(${i * 40})" fill="#f4a8c0"><path d="M0 0C-6 -8 -4 -16 0 -18C4 -16 6 -8 0 0Z"/><path d="M0 0C-6 -8 -4 -16 0 -18C4 -16 6 -8 0 0Z" transform="rotate(72)"/><path d="M0 0C-6 -8 -4 -16 0 -18C4 -16 6 -8 0 0Z" transform="rotate(144)"/><path d="M0 0C-6 -8 -4 -16 0 -18C4 -16 6 -8 0 0Z" transform="rotate(216)"/><path d="M0 0C-6 -8 -4 -16 0 -18C4 -16 6 -8 0 0Z" transform="rotate(288)"/></g>`).join('');
    return `<defs>${gradient(p + 'bg', [[0, '#f8f2e2'], [1, '#e8dcc0']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}bg)"/>`
        + `<circle cx="200" cy="112" r="64" fill="#d9412b"/><circle cx="200" cy="112" r="64" fill="none" stroke="#a8281a" stroke-width="3"/>`
        + `<path d="M0 100h130M270 100h130M0 124h110M290 124h110" stroke="#1c3a6e" stroke-width="3" opacity=".5"/>`
        + petals + waves
        + `<path d="M0 0H400V300H0Z" fill="none" stroke="#1c3a6e" stroke-width="8"/>`;
}

// 6 水族館
function aquarium(p) {
    const rand = createRandom(66);
    const weeds = [28, 70, 330, 372].map((x, i) => `<path d="M${x} 300C${x - 14} 270 ${x + 14} 250 ${x} 220S${x + 12} 180 ${x} 160" fill="none" stroke="${i % 2 ? '#2fa05a' : '#4ac070'}" stroke-width="9" stroke-linecap="round"/>`).join('');
    const bubbles = Array.from({ length: 22 }, () => `<circle cx="${f(range(rand, 10, 390))}" cy="${f(range(rand, 20, 270))}" r="${f(range(rand, 2, 6))}" fill="none" stroke="#fff" stroke-width="1.4" opacity=".7"/>`).join('');
    const rays = [60, 150, 260, 340].map(x => `<path d="M${x} 0L${x + 40} 0L${x + 90} 300L${x - 10} 300Z" fill="#fff" opacity=".07"/>`).join('');
    return `<defs>${gradient(p + 'w', [[0, '#26c0d8'], [1, '#093a6e']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}w)"/>${rays}`
        + `<path d="M0 262Q100 246 200 262T400 258V300H0Z" fill="#e8cf8a"/><path d="M0 280Q120 268 240 282T400 276V300H0Z" fill="#d4b870"/>${weeds}`
        + `<g fill="#ff6a8a"><circle cx="150" cy="262" r="9"/><circle cx="162" cy="250" r="8"/><circle cx="174" cy="262" r="9"/><circle cx="162" cy="268" r="9"/></g><path d="M250 270V230M250 250L236 238M250 244L264 230M250 258L266 250" stroke="#ff8a3a" stroke-width="6" stroke-linecap="round" fill="none"/>`
        + star(300, 276, 14, '#ff9a3a') + `<path d="M210 280q10 -14 22 0z" fill="#f4d8e8"/>`
        + fish(90, 80, 1.1, '#ff8a3a', '#fff') + fish(280, 60, 0.9, '#f5d03a', '#e8503a', -1) + fish(180, 140, 1.3, '#5a8aff', '#2a4ac8') + fish(320, 160, 1, '#ee5a9a', '#a82a6a', -1)
        + fish(70, 190, 0.8, '#7ae0a0', '#2a9a5a') + fish(250, 215, 0.9, '#c86be0', '#7a2aa8') + fish(360, 110, 0.6, '#fff', '#5ab8ff', -1)
        + `<g transform="translate(200 40)"><path d="M-22 0A22 20 0 0 1 22 0Z" fill="#f5a8e0" opacity=".85"/><path d="M-16 2q-4 20 0 30M-6 2q-2 24 2 36M6 2q3 24 -1 34M16 2q4 18 0 28" stroke="#f5a8e0" stroke-width="3" fill="none" stroke-linecap="round"/></g>`
        + bubbles;
}

// 7 花火の夜
function fireworks(p) {
    const rand = createRandom(77);
    const stars = Array.from({ length: 40 }, () => `<circle cx="${f(range(rand, 0, 400))}" cy="${f(range(rand, 0, 120))}" r="${f(range(rand, 0.6, 1.6))}" fill="#fff" opacity="${f(range(rand, 0.5, 1))}"/>`).join('');
    const bursts = [[95, 90, '#ff5a8a', 46], [225, 60, '#ffd23a', 40], [320, 112, '#5ad8ff', 44], [165, 138, '#a870ff', 30], [370, 50, '#7aff9a', 26]].map(([cx, cy, color, r]) => {
        let s = '';
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            s += `<path d="M${f(cx + Math.cos(a) * r * 0.35)} ${f(cy + Math.sin(a) * r * 0.35)}L${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/><circle cx="${f(cx + Math.cos(a) * r * 1.12)}" cy="${f(cy + Math.sin(a) * r * 1.12)}" r="2.2" fill="${color}"/>`;
        }
        return `<g>${s}<circle cx="${cx}" cy="${cy}" r="5" fill="#fff"/></g>`;
    }).join('');
    let city = '';
    let x = 0;
    while (x < 400) {
        const w = range(rand, 20, 40);
        const h = range(rand, 40, 100);
        city += `<rect x="${f(x)}" y="${f(236 - h)}" width="${f(w)}" height="${f(h)}" fill="#14123a"/>`;
        for (let wy = 236 - h + 8; wy < 228; wy += 12) for (let wx = x + 5; wx < x + w - 6; wx += 9) if (rand() < 0.5) city += `<rect x="${f(wx)}" y="${wy}" width="4" height="6" fill="#ffd86a"/>`;
        x += w + 2;
    }
    const reflections = [[95, '#ff5a8a'], [225, '#ffd23a'], [320, '#5ad8ff'], [165, '#a870ff']].map(([cx, color]) => `<rect x="${cx - 20}" y="248" width="40" height="3" rx="1.5" fill="${color}" opacity=".6"/><rect x="${cx - 12}" y="260" width="24" height="3" rx="1.5" fill="${color}" opacity=".45"/><rect x="${cx - 6}" y="272" width="12" height="3" rx="1.5" fill="${color}" opacity=".3"/>`).join('');
    return `<defs>${gradient(p + 'sky', [[0, '#080c2a'], [1, '#34246a']])}${gradient(p + 'river', [[0, '#1a1a5a'], [1, '#08082a']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}sky)"/>${stars}<circle cx="30" cy="34" r="16" fill="#fff6c8"/><circle cx="24" cy="30" r="14" fill="#34246a" opacity=".0"/>`
        + bursts + city + `<rect y="236" width="400" height="64" fill="url(#${p}river)"/>${reflections}`;
}

// 8 気球
function balloons(p) {
    const defs = [
        [90, 100, 40, ['#e8503a', '#fff4dc', '#f2c230']],
        [210, 70, 46, ['#3a8ae8', '#fff', '#e8503a']],
        [320, 120, 36, ['#7a4ac8', '#f5a8e0', '#f2c230']],
        [160, 180, 28, ['#2fa05a', '#f2f2aa', '#e8503a']],
        [40, 200, 22, ['#f28a1e', '#fff', '#3a8ae8']]
    ];
    const balloon = ([x, y, r, [c1, c2, c3]]) => `<g transform="translate(${x} ${y})">`
        + `<path d="M${-r} 0C${-r} ${-r * 1.4} ${r} ${-r * 1.4} ${r} 0C${r} ${r * 0.9} ${r * 0.3} ${r * 1.2} ${r * 0.28} ${r * 1.35}H${-r * 0.28}C${-r * 0.3} ${r * 1.2} ${-r} ${r * 0.9} ${-r} 0Z" fill="${c1}"/>`
        + `<path d="M0 ${-r * 1.15}C${r * 0.7} ${-r * 0.8} ${r * 0.5} ${r * 0.9} ${r * 0.1} ${r * 1.35}H${-r * 0.1}C${-r * 0.5} ${r * 0.9} ${-r * 0.7} ${-r * 0.8} 0 ${-r * 1.15}Z" fill="${c2}"/>`
        + `<path d="M0 ${-r * 1.15}C${r * 0.22} ${-r * 0.6} ${r * 0.2} ${r * 0.8} ${r * 0.03} ${r * 1.35}H${-r * 0.03}C${-r * 0.2} ${r * 0.8} ${-r * 0.22} ${-r * 0.6} 0 ${-r * 1.15}Z" fill="${c3}"/>`
        + `<path d="M${-r * 0.25} ${r * 1.35}L${-r * 0.18} ${r * 1.7}M${r * 0.25} ${r * 1.35}L${r * 0.18} ${r * 1.7}" stroke="#4a3020" stroke-width="1.2"/><rect x="${-r * 0.22}" y="${r * 1.7}" width="${r * 0.44}" height="${r * 0.3}" rx="2" fill="#8a5a33"/></g>`;
    let fields = '';
    const rand = createRandom(88);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) fields += `<path d="M${i * 50 - j * 14} ${250 + j * 16}h56l8 16h-56z" fill="${pick(rand, ['#7ac84a', '#d8c84a', '#4aa84a', '#c8a85a', '#9ad06a'])}" stroke="#fff" stroke-opacity=".25"/>`;
    return `<defs>${gradient(p + 'sky', [[0, '#4aa8f0'], [1, '#d8f2ff']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}sky)"/>${cloud(60, 40, 1)}${cloud(300, 30, 0.9)}${cloud(250, 200, 1.1)}${cloud(30, 150, 0.8)}`
        + `<path d="M0 230Q100 190 200 222T400 214V300H0Z" fill="#6ab84a"/>${fields}`
        + defs.map(balloon).join('')
        + bird(260, 130, 1, '#3a4a6a') + bird(280, 120, 0.8, '#3a4a6a');
}

// 9 紅葉の森
function autumn(p) {
    const rand = createRandom(99);
    const leaves = ['#d93f2a', '#f28a1e', '#f2c230', '#b8322a', '#e86a2a'];
    let trees = '';
    for (const [x, h] of [[40, 120], [120, 150], [215, 110], [300, 140], [372, 120]]) {
        trees += `<path d="M${x - 5} 250L${x - 3} ${250 - h * 0.6}L${x + 3} ${250 - h * 0.6}L${x + 5} 250Z" fill="#5a3a22"/>`;
        for (let i = 0; i < 9; i++) trees += `<circle cx="${f(x + range(rand, -26, 26))}" cy="${f(250 - h * 0.6 - range(rand, -4, h * 0.5))}" r="${f(range(rand, 12, 22))}" fill="${pick(rand, leaves)}"/>`;
    }
    const fallen = Array.from({ length: 34 }, () => leaf(f(range(rand, 5, 395)), f(range(rand, 238, 292)), f(range(rand, 0.5, 0.9)), f(range(rand, 0, 360)), pick(rand, leaves))).join('');
    const mush = [[90, 262], [330, 276]].map(([x, y]) => `<rect x="${x - 3}" y="${y}" width="6" height="10" fill="#f4e8d0"/><path d="M${x - 11} ${y}A11 9 0 0 1 ${x + 11} ${y}Z" fill="#d93f2a"/><circle cx="${x - 4}" cy="${y - 4}" r="1.8" fill="#fff"/><circle cx="${x + 4}" cy="${y - 5}" r="1.5" fill="#fff"/>`).join('');
    return `<defs>${gradient(p + 'sky', [[0, '#ffe9b8'], [1, '#f5a85a']])}${gradient(p + 'gr', [[0, '#a8622a'], [1, '#6a3a1a']])}</defs>`
        + `<rect width="400" height="300" fill="url(#${p}sky)"/><circle cx="200" cy="90" r="48" fill="#ffd27a" opacity=".6"/><circle cx="200" cy="90" r="34" fill="#fff0b0"/>`
        + `<path d="M0 200Q70 150 150 190T300 170T400 190V260H0Z" fill="#c8602a" opacity=".8"/>${trees}`
        + `<path d="M0 240Q100 226 200 240T400 236V300H0Z" fill="url(#${p}gr)"/>${fallen}${mush}`
        + `<g transform="translate(228 258)"><path d="M26 6Q58 -6 52 -30Q40 -10 22 -6Z" fill="#e8742a"/><path d="M52 -30Q58 -22 54 -14Q46 -18 48 -26Z" fill="#fff"/><ellipse cx="6" cy="0" rx="26" ry="14" fill="#e8742a"/><path d="M-20 -8L-28 -38L-12 -22Z" fill="#e8742a"/><path d="M-20 -8L-30 -26" stroke="#2a1a1a" stroke-width="2"/><path d="M-22 -4L-40 0L-22 6Z" fill="#f4e8d0"/><circle cx="-28" cy="-3" r="2" fill="#2a1a1a"/><path d="M-4 8V18M14 8V18" stroke="#2a1a1a" stroke-width="5" stroke-linecap="round"/></g>`
        + bird(70, 50, 1, '#6a3a1a') + bird(330, 40, 0.9, '#6a3a1a');
}

// 10 宇宙
function space(p) {
    const rand = createRandom(110);
    const stars = Array.from({ length: 70 }, () => `<circle cx="${f(range(rand, 0, 400))}" cy="${f(range(rand, 0, 300))}" r="${f(range(rand, 0.5, 1.8))}" fill="${pick(rand, ['#fff', '#cfe8ff', '#ffe8c0'])}" opacity="${f(range(rand, 0.5, 1))}"/>`).join('');
    const nebula = [[90, 70, 70, '#e8409a'], [130, 90, 55, '#8a3ae8'], [330, 230, 80, '#3ac8e8'], [290, 250, 50, '#3a6ae8']].map(([x, y, r, c]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity=".22"/>`).join('');
    const craters = [[0, 0, 7], [-12, 12, 4], [10, 10, 5], [14, -14, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#9a9aaa"/>`).join('');
    return `<defs><radialGradient id="${p}bg" cx=".5" cy=".5" r=".8"><stop offset="0" stop-color="#2a0a4a"/><stop offset="1" stop-color="#04040e"/></radialGradient>`
        + `<radialGradient id="${p}pl" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#ffc878"/><stop offset="1" stop-color="#c8502a"/></radialGradient>`
        + `<radialGradient id="${p}bl" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#8ad8ff"/><stop offset="1" stop-color="#1a4a9a"/></radialGradient></defs>`
        + `<rect width="400" height="300" fill="url(#${p}bg)"/>${nebula}${stars}`
        + `<g transform="translate(110 110)"><ellipse rx="74" ry="16" fill="none" stroke="#f2d08a" stroke-width="9" opacity=".6" transform="rotate(-18)"/><circle r="40" fill="url(#${p}pl)"/><path d="M-38 -10Q0 4 38 -14M-34 14Q0 26 34 10" fill="none" stroke="#a8381a" stroke-width="4" opacity=".5"/><path d="M-72 4Q0 40 72 -8" fill="none" stroke="#f2d08a" stroke-width="9" opacity=".75" transform="rotate(-18)" stroke-dasharray="0 0"/></g>`
        + `<g transform="translate(320 70)"><circle r="26" fill="url(#${p}bl)"/><path d="M-24 -6Q0 4 24 -8M-20 10Q0 18 20 8" stroke="#fff" stroke-width="3" opacity=".5" fill="none"/></g>`
        + `<g transform="translate(250 190)"><circle r="22" fill="#cfcfda"/>${craters}</g>`
        + `<g transform="translate(70 240) rotate(40)"><path d="M0 -34C12 -20 12 6 8 20H-8C-12 6 -12 -20 0 -34Z" fill="#f4f4fa"/><path d="M0 -34C6 -28 8 -22 8 -16H-8C-8 -22 -6 -28 0 -34Z" fill="#e8503a"/><circle cx="0" cy="-6" r="6" fill="#7ac8ff" stroke="#3a4a6a" stroke-width="2"/><path d="M-8 8L-18 24L-8 20ZM8 8L18 24L8 20Z" fill="#e8503a"/><path d="M-6 20Q0 44 6 20Z" fill="#ffb02a"/><path d="M-3 20Q0 36 3 20Z" fill="#fff0a0"/></g>`
        + `<path d="M390 160L300 130" stroke="#fff" stroke-width="2.4" opacity=".8" stroke-linecap="round"/><circle cx="392" cy="161" r="5" fill="#fff"/>`
        + star(190, 40, 8, '#ffe08a') + star(350, 180, 6, '#ffe08a');
}

export const PICTURES = [
    { name: '夕焼けの海', draw: sunsetSea },
    { name: '山の湖', draw: mountainLake },
    { name: '町並み', draw: town },
    { name: '花畑', draw: flowerField },
    { name: '和柄', draw: wagara },
    { name: '水族館', draw: aquarium },
    { name: '花火の夜', draw: fireworks },
    { name: '気球', draw: balloons },
    { name: '紅葉の森', draw: autumn },
    { name: '宇宙', draw: space }
];

export const pictureName = (index) => PICTURES[index].name;

// 絵そのもの（400×300 の座標で、<g> に入れて使う）。はみ出した部分は切る
export const pictureMarkup = (index, prefix) =>
    `<clipPath id="${prefix}clip"><rect width="${PIC_W}" height="${PIC_H}"/></clipPath><g clip-path="url(#${prefix}clip)">${PICTURES[index].draw(prefix)}</g>`;

// 小さな絵の見本（絵を選ぶボタン・タイトル）
// prefix は、同じ絵を画面に2か所以上出すときに、変える（グラデーションの id が重なると、隠れている方が使われて、描けなくなる）
export const pictureThumb = (index, { cls = '', prefix = `t${index}-` } = {}) =>
    `<svg class="thumb ${cls}" viewBox="0 0 ${PIC_W} ${PIC_H}" aria-hidden="true" preserveAspectRatio="xMidYMid slice">${pictureMarkup(index, prefix)}</svg>`;

/**
 * 画面の「素材」の入れ物（見えない svg）の中身。絵（id: picture）と、ピースの切り抜き（id: cp-<番号>）を入れる
 * ピースの svg と盤は、これを use・clip-path で参照する
 */
export function symbolsMarkup(picture, cut) {
    const clips = [];
    for (let r = 0; r < cut.rows; r++) for (let c = 0; c < cut.cols; c++) clips.push(`<clipPath id="cp-${r * cut.cols + c}"><path d="${piecePath(cut, r, c)}"/></clipPath>`);
    return `<defs><g id="picture">${pictureMarkup(picture, 'main-')}</g>${clips.join('')}</defs>`;
}

// ピース1枚の svg（トレイ・ドラッグ中の見た目）。大きさは CSS が決める
export function pieceSvg(cut, piece) {
    const r = Math.floor(piece / cut.cols);
    const c = piece % cut.cols;
    const box = pieceBox(cut, r, c);
    const stroke = cut.cell * 0.022;
    return `<svg class="piece-svg" viewBox="${f(box.x)} ${f(box.y)} ${f(box.w)} ${f(box.h)}" aria-hidden="true">`
        + `<g clip-path="url(#cp-${piece})"><use href="#picture"/></g>`
        + `<path d="${piecePath(cut, r, c)}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="${f(stroke * 2.6)}" stroke-linejoin="round" opacity=".55"/>`
        + `<path d="${piecePath(cut, r, c)}" fill="none" stroke="rgba(10,20,16,.7)" stroke-width="${f(stroke)}" stroke-linejoin="round"/></svg>`;
}

// 見本のための、切り口つきの小さなパズル（遊び方の図・タイトルの絵）。自前の defs を持つ
//   placed：はまっているピースの番号（省くと全部）。moved：はまらずに浮かせるピース { piece, dx, dy, rot }
//   slots：はまっていない場所の見せ方（'frame' 枠の線・'plain' 線なし・'ghost' 下絵と枠）
//   joined：はまっているピースを、境目の線なしでつなげて描く。glow：場所を金色に光らせるピース
//   viewBox：見える範囲（省くと全体）
export function miniPuzzle({ picture, cols, rows, seed = 5, prefix, placed = null, width = 160, moved = [], slots = 'frame', joined = false, glow = [], viewBox = null }) {
    const cut = createCut({ seed, cols, rows });
    const defs = [];
    const parts = [];
    const cover = [];
    const lines = [];
    const solid = [];
    const glows = [];
    const stroke = f(cut.cell * 0.022);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const i = r * cols + c;
            const d = piecePath(cut, r, c);
            defs.push(`<clipPath id="${prefix}cp${i}"><path d="${d}"/></clipPath>`);
            const move = moved.find(m => m.piece === i);
            const isPlaced = (placed ? placed.includes(i) : true) && !move;
            if (glow.includes(i)) glows.push(`<path d="${d}" fill="rgba(255,217,119,.28)" stroke="#ffd977" stroke-width="${f(cut.cell * 0.04)}"/>`);
            if (isPlaced) {
                solid.push(d);
                if (!joined) parts.push(`<g><g clip-path="url(#${prefix}cp${i})"><use href="#${prefix}pic"/></g><path d="${d}" fill="none" stroke="rgba(10,20,16,.65)" stroke-width="${stroke}"/></g>`);
            } else {
                cover.push(d);
                lines.push(d);
            }
            if (move) {
                const transform = `translate(${move.dx} ${move.dy}) rotate(${move.rot ?? 0} ${f((c + 0.5) * cut.cell)} ${f((r + 0.5) * cut.cell)})`;
                parts.push(`<g transform="${transform}" style="filter:drop-shadow(0 3px 3px rgba(0,0,0,.5))"><g clip-path="url(#${prefix}cp${i})"><use href="#${prefix}pic"/></g><path d="${d}" fill="none" stroke="rgba(10,20,16,.7)" stroke-width="${stroke}"/></g>`);
            }
        }
    }
    const union = joined && solid.length ? `<clipPath id="${prefix}union"><path d="${solid.join('')}"/></clipPath>` : '';
    const body = joined && solid.length ? `<g clip-path="url(#${prefix}union)"><use href="#${prefix}pic"/></g>` : '';
    const ghost = slots === 'ghost' ? `<use href="#${prefix}pic" opacity=".28"/>` : '';
    const frame = slots === 'plain' ? '' : `<path d="${lines.join('')}" fill="none" stroke="rgba(255,255,255,.42)" stroke-width="${stroke * 1.2}"/>`;
    const slotLayer = cover.length ? `<path d="${cover.join('')}" fill="${slots === 'ghost' ? 'rgba(14,40,31,.72)' : 'rgb(14,40,31)'}"/>${frame}` : '';
    const vb = viewBox ?? '-20 -20 440 340';
    const [, , vw, vh] = vb.split(' ').map(Number);
    const height = Math.round(width * vh / vw);
    return `<svg class="mini-puzzle" width="${width}" height="${height}" viewBox="${vb}" aria-hidden="true"><defs><g id="${prefix}pic">${pictureMarkup(picture, prefix)}</g>${defs.join('')}${union}</defs>`
        + `<rect x="0" y="0" width="400" height="300" fill="rgb(14,40,31)"/>${ghost}${slotLayer}${glows.join('')}${body}${parts.join('')}`
        + `<rect x="0" y="0" width="400" height="300" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3"/></svg>`;
}

// 見本のためのピース1枚（トレイの絵）。自前の defs を持つ。size：1辺（px）
export function miniPiece({ picture, cols, rows, seed = 5, piece, prefix, size = 40 }) {
    const cut = createCut({ seed, cols, rows });
    const r = Math.floor(piece / cols);
    const c = piece % cols;
    const box = pieceBox(cut, r, c);
    const d = piecePath(cut, r, c);
    const k = size / cut.cell;
    return `<svg class="mini-piece" width="${f(box.w * k)}" height="${f(box.h * k)}" viewBox="${f(box.x)} ${f(box.y)} ${f(box.w)} ${f(box.h)}" aria-hidden="true">`
        + `<defs><g id="${prefix}pic">${pictureMarkup(picture, prefix)}</g><clipPath id="${prefix}cp"><path d="${d}"/></clipPath></defs>`
        + `<g clip-path="url(#${prefix}cp)"><use href="#${prefix}pic"/></g><path d="${d}" fill="none" stroke="rgba(10,20,16,.7)" stroke-width="${f(cut.cell * 0.022)}"/></svg>`;
}

export { SVG_NS };
