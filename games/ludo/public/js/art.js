/**
 * ルドーの盤・駒・サイコロの絵（すべて SVG で自作）
 * 盤は 15×15 のマスの十字の道。座標は SVG の viewBox（0〜15）で、1マス＝1。駒の位置は rules.js の progress（p）から決める
 * 4色は、色だけでなく駒の模様（赤＝丸・青＝三角・黄＝四角・緑＝十字）でも区別できる
 */

import { RING, YARD, GOAL, HOME_START, START_STEP, PIECES, isSafeRing, ringOf } from './rules.js';

const NS = 'http://www.w3.org/2000/svg';

// 外周 52 マス（時計まわり。0 が赤の出口）のマス座標 [列, 行]
const line = (c, r, dc, dr, n) => Array.from({ length: n }, (_, i) => [c + dc * i, r + dr * i]);
export const RING_CELLS = [
    ...line(1, 6, 1, 0, 5), ...line(6, 5, 0, -1, 6), ...line(7, 0, 1, 0, 2), ...line(8, 1, 0, 1, 5),
    ...line(9, 6, 1, 0, 6), ...line(14, 7, 0, 1, 2), ...line(13, 8, -1, 0, 5), ...line(8, 9, 0, 1, 6),
    ...line(7, 14, -1, 0, 2), ...line(6, 13, 0, -1, 5), ...line(5, 8, -1, 0, 6), ...line(0, 7, 0, -1, 2)
];

// 点を、盤の中心のまわりに時計まわりに 90° ずつ回す（赤の座標から、ほかの色の座標を作る）
const rotate = ([x, y], times) => {
    let p = [x, y];
    for (let i = 0; i < times; i++) p = [15 - p[1], p[0]];
    return p;
};

const YARD_SLOTS = [[2, 2], [4, 2], [2, 4], [4, 4]];
const HOME_CELLS = [1, 2, 3, 4, 5].map(c => [c, 7]); // 赤のゴール前の道（左から中心へ）
const GOAL_BASE = [6.9, 7.5];                         // 赤のゴール（中心の三角）の中

// 駒（色 color・進み具合 p・同じ色の何番目か index）の中心の座標
export function pointOf(color, p, index = 0) {
    if (p === YARD) return rotate(YARD_SLOTS[index], color);
    if (p === GOAL) return rotate([GOAL_BASE[0], GOAL_BASE[1] + (index - 1.5) * 0.3], color);
    if (p >= HOME_START) {
        const [c, r] = rotate(HOME_CELLS[p - HOME_START].map(v => v + 0.5), color);
        return [c, r];
    }
    const [c, r] = RING_CELLS[ringOf(color, p)];
    return [c + 0.5, r + 0.5];
}

// 全員の駒の位置。同じマスに複数あれば、少しずらして小さくする。[{ seat, piece, x, y, scale }]
export function layoutPieces(players) {
    const list = [];
    players.forEach((pl, seat) => {
        const goalOrder = [];
        pl.pieces.forEach((p, piece) => {
            const index = p === GOAL ? goalOrder.push(piece) - 1 : piece;
            const [x, y] = pointOf(pl.color, p, index);
            list.push({ seat, piece, p, x, y, scale: p === GOAL ? 0.6 : 1 });
        });
    });
    // 外周とゴール前の道は、同じマスの駒をずらす
    const groups = new Map();
    list.forEach(item => {
        if (item.p === YARD || item.p === GOAL) return;
        const key = `${item.x.toFixed(2)},${item.y.toFixed(2)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    });
    const spots = { 2: [[-0.2, 0], [0.2, 0]], 3: [[-0.2, -0.17], [0.2, -0.17], [0, 0.2]], 4: [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]] };
    groups.forEach(items => {
        if (items.length < 2) return;
        const offsets = spots[Math.min(items.length, 4)];
        items.forEach((item, i) => {
            const [dx, dy] = offsets[i % offsets.length];
            item.x += dx;
            item.y += dy;
            item.scale = 0.66;
        });
    });
    return list;
}

// 押し間違えやすいほど近いと見なす距離（マス）。隣・斜め・1マスあけまで
export const NEAR_DISTANCE = 2;

// 駒 piece を押したとき、近くに「動かすと結果が違う」ほかの動かせる駒があるか
// 同じマス（from が同じ）の駒は、どれを動かしても同じなので数えない
export function needsConfirm(players, seat, moves, piece) {
    const from = moves.find(m => m.piece === piece)?.from;
    const items = layoutPieces(players).filter(item => item.seat === seat);
    const self = items.find(item => item.piece === piece);
    if (from === undefined || !self) return false;
    return moves.some(m => {
        if (m.from === from) return false;
        const other = items.find(item => item.piece === m.piece);
        return Math.hypot(other.x - self.x, other.y - self.y) <= NEAR_DISTANCE;
    });
}

// 駒の模様（白い図形）
function markShape(color, r) {
    switch (color) {
        case 0: return `<circle class="mk" r="${r * 0.95}"/>`;
        case 1: return `<path class="mk" d="M0 ${-r * 1.15}L${r * 1.1} ${r * 0.85}H${-r * 1.1}Z"/>`;
        case 2: return `<rect class="mk" x="${-r * 0.9}" y="${-r * 0.9}" width="${r * 1.8}" height="${r * 1.8}" rx="${r * 0.15}"/>`;
        default: return `<path class="mk" d="M${-r * 0.4} ${-r * 1.1}h${r * 0.8}v${r * 0.7}h${r * 0.7}v${r * 0.8}h${-r * 0.7}v${r * 0.7}h${-r * 0.8}v${-r * 0.7}h${-r * 0.7}v${-r * 0.8}h${r * 0.7}Z"/>`;
    }
}

// 駒の絵（原点が中心、半径 0.36）
export const tokenMarkup = (color) => `<g class="tok c${color}">
    <circle class="tok-shadow" cx="0.03" cy="0.06" r="0.36"/>
    <circle class="tok-body" r="0.36"/>
    <circle class="tok-ring" r="0.27"/>
    ${markShape(color, 0.16)}
</g>`;

// 色の印だけの小さな絵（人の欄・遊び方の文中）
export const markSvg = (color, size = 18) => `<svg class="mark-svg" width="${size}" height="${size}" viewBox="-0.45 -0.45 0.9 0.9" aria-hidden="true">${tokenMarkup(color)}</svg>`;

const starPath = (cx, cy, R) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? R * 0.42 : R;
        pts.push(`${(cx + Math.cos(a) * r).toFixed(3)},${(cy + Math.sin(a) * r).toFixed(3)}`);
    }
    return `M${pts.join('L')}Z`;
};

// 盤（マス・陣地・中央）。駒は含まない
export function boardMarkup(colors = [0, 1, 2, 3]) {
    const parts = [];
    parts.push('<rect class="board-bg" x="0" y="0" width="15" height="15" rx="0.5"/>');
    // 陣地
    for (let color = 0; color < 4; color++) {
        const [cx, cy] = rotate([3, 3], color);
        const used = colors.includes(color);
        parts.push(`<g class="yard c${color}${used ? '' : ' unused'}">
            <rect x="${cx - 3}" y="${cy - 3}" width="6" height="6" rx="0.6"/>
            <rect class="yard-in" x="${cx - 2.2}" y="${cy - 2.2}" width="4.4" height="4.4" rx="0.5"/>
            <g transform="translate(${cx} ${cy}) scale(1.6)" class="yard-mark">${markShape(color, 0.5)}</g>
            ${YARD_SLOTS.map(slot => { const [sx, sy] = rotate(slot, color); return `<circle class="slot" cx="${sx}" cy="${sy}" r="0.45"/>`; }).join('')}
        </g>`);
    }
    // 外周のマス
    RING_CELLS.forEach(([c, r], ring) => {
        const start = ring % START_STEP === 0;
        const color = start ? ring / START_STEP : null;
        const cls = ['cell', start ? `start c${color}${colors.includes(color) ? '' : ' unused'}` : ''].join(' ');
        parts.push(`<rect class="${cls}" x="${c}" y="${r}" width="1" height="1"/>`);
        if (isSafeRing(ring) && !start) parts.push(`<path class="star" d="${starPath(c + 0.5, r + 0.5, 0.34)}"/>`);
        if (start) parts.push(`<g class="start-mark c${color}" transform="translate(${c + 0.5} ${r + 0.5})">${markShape(color, 0.2)}</g>`);
    });
    // ゴール前の道
    for (let color = 0; color < 4; color++) {
        HOME_CELLS.forEach(([c, r]) => {
            const [x, y] = rotate([c + 0.5, r + 0.5], color);
            parts.push(`<rect class="cell home c${color}${colors.includes(color) ? '' : ' unused'}" x="${x - 0.5}" y="${y - 0.5}" width="1" height="1"/>`);
        });
    }
    // 中央（4色の三角）
    for (let color = 0; color < 4; color++) {
        const pts = [[6, 6], [6, 9], [7.5, 7.5]].map(pt => rotate(pt, color).join(',')).join(' ');
        parts.push(`<polygon class="goal c${color}${colors.includes(color) ? '' : ' unused'}" points="${pts}"/>`);
    }
    return parts.join('');
}

// 盤全体の SVG の中身（viewBox は 0 0 15 15）
export function drawBoard(svg, colors) {
    svg.setAttribute('viewBox', '0 0 15 15');
    svg.innerHTML = `<g class="board">${boardMarkup(colors)}</g><g class="ghosts"></g><g class="pieces"></g>`;
}

// 駒の層の更新（駒ごとに同じ要素を使い回すので、位置が変わると滑るように動く）
// opts: { movable: Set（動かせる駒 "seat,piece"）, recommended: "seat,piece" か null, selected: 1回押して選んだ駒 "seat,piece" か null, ghosts: [{x,y}]（行き先）, trail: [[x,y]…]（直前に動いた駒の元のマスと行き先）, fresh: Set（動いた駒） }
export function drawPieces(svg, players, opts = {}) {
    const layer = svg.querySelector('.pieces');
    const ghosts = svg.querySelector('.ghosts');
    const movable = opts.movable ?? new Set();
    layoutPieces(players).forEach(item => {
        const key = `${item.seat},${item.piece}`;
        let el = layer.querySelector(`[data-key="${key}"]`);
        if (!el) {
            el = document.createElementNS(NS, 'g');
            el.dataset.key = key;
            el.dataset.seat = String(item.seat);
            el.dataset.piece = String(item.piece);
            el.innerHTML = `<g class="pc-in">${tokenMarkup(players[item.seat].color)}</g><circle class="pc-hit" r="0.55"/><circle class="pc-pulse" r="0.5"/>`;
            layer.appendChild(el);
        }
        el.setAttribute('class', ['pc', movable.has(key) ? 'movable' : '', opts.recommended === key ? 'recommended' : '', opts.selected === key ? 'selected' : '', opts.fresh?.has(key) ? 'fresh' : ''].filter(Boolean).join(' '));
        el.style.transform = `translate(${item.x}px, ${item.y}px)`;
        el.firstElementChild.style.transform = `scale(${item.scale})`;
    });
    const trail = (opts.trail ?? []).map(([x, y], i) => `<circle class="trail${i ? ' to' : ''}" cx="${x}" cy="${y}" r="0.44"/>`).join('');
    ghosts.innerHTML = trail + (opts.ghosts ?? []).map(g => `<circle class="ghost${g.capture ? ' capture' : ''}" cx="${g.x}" cy="${g.y}" r="0.3"/>`).join('');
}

// 駒を静かに描いた盤の SVG の文字列（遊び方の図・タイトルの絵）
// opts: { colors, pieces: [{ color, pieces: [p…] }…]（席ごと）, viewBox, px（幅）, ghosts: [[x,y]…], marks: [[x,y,'×'|'○']…] }
export function boardSvg({ colors = [0, 1, 2, 3], players = [], viewBox = '0 0 15 15', px = 120, ghosts = [], marks = [] }) {
    const [, , w, h] = viewBox.split(' ').map(Number);
    const pieces = layoutPieces(players).map(item => `<g transform="translate(${item.x} ${item.y}) scale(${item.scale})">${tokenMarkup(players[item.seat].color)}</g>`).join('');
    const ghostMarkup = ghosts.map(([x, y]) => `<circle class="ghost" cx="${x}" cy="${y}" r="0.3"/>`).join('');
    const markMarkup = marks.map(([x, y, ch]) => `<text class="board-mark ${ch === '×' ? 'ng' : 'ok'}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${ch}</text>`).join('');
    return `<svg class="board-svg" viewBox="${viewBox}" style="width:${px}px;height:${Math.round(px * h / w)}px" aria-hidden="true"><g class="board">${boardMarkup(colors)}</g>${ghostMarkup}${pieces}${markMarkup}</svg>`;
}

// サイコロの目（value 1〜6。null なら目なし）
const PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
};
export function diceMarkup(value, size = 64, cls = '') {
    const pips = (PIPS[value] ?? []).map(([x, y]) => `<circle class="pip${value === 1 ? ' one' : ''}" cx="${24 + x * 11}" cy="${24 + y * 11}" r="4.6"/>`).join('');
    return `<svg class="dice-svg ${cls}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect class="die" x="2" y="2" width="44" height="44" rx="9"/>${pips}</svg>`;
}

export { RING, PIECES };
