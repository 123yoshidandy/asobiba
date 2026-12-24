/**
 * 絵（自作の SVG）
 * - 地図：都市を丸で、路線を都市の間に並べた車両（長さの数の四角）で描く。複線は左右にずらす
 * - 列車カード：色の札。機関車は虹の帯
 */

import { CITIES, ROUTES, MAP_W, MAP_H } from './map.js';

export const CARD_COLORS = {
    red: '#d8433b', orange: '#ec8a2c', yellow: '#f0c63a', green: '#47a64f', blue: '#3a7bd5',
    pink: '#e57fb2', white: '#f3f1ea', black: '#34343a', gray: '#b9b4a8'
};
// プレイヤーの列車の色
export const PLAYER_COLORS = ['#2c6fd6', '#d9443a', '#2f9b52', '#e2a915', '#3b3b44'];
export const PLAYER_COLOR_NAMES = ['青', '赤', '緑', '黄', '黒'];

const CITY_R = 9;
const CAR_H = 11;
const GAP = 3;
const DOUBLE_OFFSET = 7.5;

// 都市の名前の置き場所：右・左・上・下。込み合うところと、地図の端では、重ならず外に出ない向きにする
const LABEL = {
    vancouver: 'right', seattle: 'right', portland: 'right', sanfrancisco: 'right', losangeles: 'below',
    calgary: 'above', helena: 'right', saltlakecity: 'below', lasvegas: 'below', phoenix: 'below', elpaso: 'below',
    santafe: 'left', denver: 'right', winnipeg: 'above', duluth: 'right', omaha: 'left', kansascity: 'right',
    oklahomacity: 'belowLeft', dallas: 'right', houston: 'left', saultstmarie: 'above', chicago: 'right', saintlouis: 'below',
    littlerock: 'below', neworleans: 'right', toronto: 'above', pittsburgh: 'above', nashville: 'below', atlanta: 'left',
    miami: 'left', montreal: 'left', boston: 'belowLeft', newyork: 'left', washington: 'belowLeft', raleigh: 'left', charleston: 'below'
};
const LABEL_AT = {
    right: [13, 7, 'start'], left: [-13, 7, 'end'], above: [0, -15, 'middle'], below: [0, 29, 'middle'], belowLeft: [8, 29, 'end']
};

// 路線の線（複線はずらす）：{ x1, y1, x2, y2 }
export function routeLine(route) {
    const a = CITIES[route.a];
    const b = CITIES[route.b];
    let { x: x1, y: y1 } = a;
    let { x: x2, y: y2 } = b;
    if (route.pair !== null) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const d = Math.hypot(dx, dy);
        const side = route.id < route.pair ? -1 : 1;
        const ox = (-dy / d) * DOUBLE_OFFSET * side;
        const oy = (dx / d) * DOUBLE_OFFSET * side;
        x1 += ox; y1 += oy; x2 += ox; y2 += oy;
    }
    return { x1, y1, x2, y2 };
}

// 点 (x, y) に一番近い路線（filter に合うもの）。遠すぎれば null
export function nearestRoute(x, y, filter = () => true, limit = 45) {
    let best = null;
    ROUTES.forEach(r => {
        if (!filter(r)) return;
        const { x1, y1, x2, y2 } = routeLine(r);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
        const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        if (d <= limit && (!best || d < best.d)) best = { id: r.id, d };
    });
    return best?.id ?? null;
}

// 色だけに頼らない印（赤は丸、橙は三角、黄は四角、緑はひし形、青は十字、桃は輪、白は横棒、黒は×）。中心 (x, y)、半径 r
function colorMark(color, x, y, r) {
    const n = (v) => v.toFixed(1);
    const dot = (rr, sweep = 0) => `M${n(x - rr)} ${n(y)}a${rr} ${rr} 0 1 ${sweep} ${n(rr * 2)} 0a${rr} ${rr} 0 1 ${sweep} ${n(-rr * 2)} 0z`;
    const d = {
        red: () => dot(r * 0.8),
        orange: () => `M${n(x)} ${n(y - r)}L${n(x + r)} ${n(y + r * 0.75)}H${n(x - r)}Z`,
        yellow: () => `M${n(x - r * 0.75)} ${n(y - r * 0.75)}h${n(r * 1.5)}v${n(r * 1.5)}h${n(-r * 1.5)}z`,
        green: () => `M${n(x)} ${n(y - r)}L${n(x + r)} ${n(y)}L${n(x)} ${n(y + r)}L${n(x - r)} ${n(y)}Z`,
        blue: () => `M${n(x - r / 3)} ${n(y - r)}h${n(r / 1.5)}v${n(r / 1.5)}h${n(r / 1.5)}v${n(r / 1.5)}h${n(-r / 1.5)}v${n(r / 1.5)}h${n(-r / 1.5)}v${n(-r / 1.5)}h${n(-r / 1.5)}v${n(-r / 1.5)}h${n(r / 1.5)}z`,
        pink: () => dot(r) + dot(r * 0.5, 1),
        white: () => `M${n(x - r)} ${n(y - r * 0.35)}h${n(r * 2)}v${n(r * 0.7)}h${n(-r * 2)}z`,
        black: () => `M${n(x - r)} ${n(y - r * 0.6)}l${n(r * 0.4)} ${n(-r * 0.4)}L${n(x)} ${n(y - r * 0.4)}l${n(r * 0.6)} ${n(-r * 0.6)}l${n(r * 0.4)} ${n(r * 0.4)}L${n(x + r * 0.4)} ${n(y)}l${n(r * 0.6)} ${n(r * 0.6)}l${n(-r * 0.4)} ${n(r * 0.4)}L${n(x)} ${n(y + r * 0.4)}l${n(-r * 0.6)} ${n(r * 0.6)}l${n(-r * 0.4)} ${n(-r * 0.4)}L${n(x - r * 0.4)} ${n(y)}z`
    }[color];
    const fill = color === 'white' || color === 'yellow' ? 'rgba(60,40,20,.65)' : 'rgba(255,255,255,.8)';
    return d ? `<path class="color-mark" d="${d()}" style="fill:${fill};stroke:none" pointer-events="none"/>` : '';
}

// 持ち主の印（席 1 は点、2 は線、3 は二点、4 は三点。席 0 は無地）
function seatMark(seat, x, y) {
    const dots = { 1: [0], 3: [-3.5, 3.5], 4: [-5, 0, 5] }[seat];
    if (dots) return dots.map(dx => `<circle cx="${(x + dx).toFixed(1)}" cy="${y}" r="1.8" style="fill:#fff;stroke:none" pointer-events="none"/>`).join('');
    return seat === 2 ? `<rect x="${(x - 5).toFixed(1)}" y="${y - 1.2}" width="10" height="2.4" style="fill:#fff;stroke:none" pointer-events="none"/>` : '';
}

function routeCars(route, cls, fill, mark = () => '') {
    const { x1, y1, x2, y2 } = routeLine(route);
    const d = Math.hypot(x2 - x1, y2 - y1);
    const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    const usable = d - CITY_R * 2 - 4;
    const car = (usable - GAP * (route.len - 1)) / route.len;
    const parts = [];
    for (let i = 0; i < route.len; i++) {
        const along = CITY_R + 2 + i * (car + GAP);
        parts.push(`<rect x="${along.toFixed(1)}" y="${-CAR_H / 2}" width="${car.toFixed(1)}" height="${CAR_H}" rx="2" fill="${fill}"/>${mark(along + car / 2, 0)}`);
    }
    return `<g class="${cls}" data-route="${route.id}" transform="translate(${x1.toFixed(1)} ${y1.toFixed(1)}) rotate(${angle.toFixed(2)})">${parts.join('')}</g>`;
}

// 地図。opts：{ claimed（路線ごとの持ち主）, blocked（使えない路線の Set）, selected（選んだ路線）,
//              ticketCities（目的地の都市 → 'todo' か 'done'）, highlight（光らせる路線の Set）,
//              pairs（結んで光らせる目的地の組 [{ a, b, n?（番号）, on?（false なら薄く） }]） }
export function mapSvg(opts = {}) {
    const { claimed = [], blocked = new Set(), selected = null, ticketCities = new Map(), highlight = new Set(), pairs = [] } = opts;
    const routes = ROUTES.map(r => {
        const owner = claimed[r.id];
        if (owner !== null && owner !== undefined) return routeCars(r, `m-route claimed p${owner}`, PLAYER_COLORS[owner], (x, y) => seatMark(owner, x, y));
        const classes = ['m-route', `c-${r.color}`];
        if (blocked.has(r.id)) classes.push('blocked');
        if (highlight.has(r.id)) classes.push('hint');
        return routeCars(r, classes.join(' '), CARD_COLORS[r.color], (x, y) => colorMark(r.color, x, y, 3.8));
    }).join('');
    const sel = selected !== null ? routeCars(ROUTES[selected], 'm-route selected', 'none') : '';
    const cities = Object.entries(CITIES).map(([id, c]) => {
        const mark = ticketCities.get(id);
        const ring = mark ? `<circle cx="${c.x}" cy="${c.y}" r="${CITY_R + 6}" class="m-ring ${mark}"/>` : '';
        const [dx, dy, anchor] = LABEL_AT[LABEL[id] ?? 'right'];
        return `${ring}<circle cx="${c.x}" cy="${c.y}" r="${CITY_R}" class="m-city"/><text x="${c.x + dx}" y="${c.y + dy}" text-anchor="${anchor}" class="m-label${mark ? ' on' : ''}">${c.name}</text>`;
    }).join('');
    const marks = pairs.map(({ a, b, n, on = true }) => {
        const [from, to] = [CITIES[a], CITIES[b]];
        // 番号の丸は、同じ都市の組が重ならないように横へずらす
        const ends = [from, to].map(c => (n === undefined
            ? `<circle cx="${c.x}" cy="${c.y}" r="${CITY_R + 14}" class="m-pair-end"/>`
            : `<circle cx="${c.x + (n - 2) * 24}" cy="${c.y}" r="32" class="m-pin"/><text x="${c.x + (n - 2) * 24}" y="${c.y}" class="m-pin-text">${n}</text>`)).join('');
        return `<g class="m-pair${on ? '' : ' off'}"><line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}"/>${ends}</g>`;
    }).join('');
    return `<svg class="map-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" role="img" aria-label="北米の地図"><rect width="${MAP_W}" height="${MAP_H}" rx="18" class="m-bg"/>${routes}${sel}${cities}${marks}</svg>`;
}

// 列車カード（色の札）
export function cardSvg(color) {
    const fill = color === 'loco'
        ? '<rect x="2" y="2" width="36" height="24" rx="5" fill="url(#rainbow)"/>'
        : `<rect x="2" y="2" width="36" height="24" rx="5" fill="${CARD_COLORS[color]}"/>`;
    const defs = color === 'loco'
        ? '<defs><linearGradient id="rainbow" x1="0" x2="1"><stop offset="0" stop-color="#d8433b"/><stop offset=".25" stop-color="#f0c63a"/><stop offset=".5" stop-color="#47a64f"/><stop offset=".75" stop-color="#3a7bd5"/><stop offset="1" stop-color="#e57fb2"/></linearGradient></defs>'
        : '';
    return `<svg class="card-svg" viewBox="0 0 40 28" aria-hidden="true">${defs}${fill}<path d="M10 19h20M12 19v-6h10v-4h6v10M14 22.5a1.6 1.6 0 1 0 0 .1M26 22.5a1.6 1.6 0 1 0 0 .1" class="card-glyph${color === 'white' || color === 'yellow' ? ' dark' : ''}"/>${colorMark(color, 32, 8, 3.6)}</svg>`;
}

export const LINE_ICONS = {
    home: '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5"/></svg>',
    help: '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.2v.1"/></svg>',
    people: '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2M16 5.2a3 3 0 0 1 0 5.6M18 13.9c1.7.7 2.8 2.4 3 5.1"/></svg>',
    ticket: '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4Z"/><path d="M9 7v10" stroke-dasharray="2 2"/></svg>',
    log: '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h12M6 10h12M6 15h8M6 20h5"/></svg>'
};
