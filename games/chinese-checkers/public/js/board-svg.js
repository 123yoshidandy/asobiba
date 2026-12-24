/**
 * 六角の星形の盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤の中心を原点に、穴どうしの距離を 1 として描く。orient：どの陣を画面の下にするか（0〜5。自分の陣を下に見せる）。星は60度ごとに同じ形なので、
 * 回しても、盤の外形（幅 約 13.7・高さ 約 15.8）は変わらない。
 * 一部の穴だけ（only）も描ける（遊び方の図）。その場合は、描く穴を囲む大きさになる。
 */

import { CELLS, CORNERS, CORNER_OF, CENTER, planeOf } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const HOLE_R = 0.43;
const PEG_SIZE = 0.9;
const PLATE_R = 8.05;   // 盤の板の、星の先端までの半径
const rad = (deg) => (deg * Math.PI) / 180;

// 穴の位置（画面の座標）：盤の中心を原点にして、orient の陣が下になるよう回す
export function positionOf(i, orient = 0) {
    const [px, py] = planeOf(i);
    const x = px - CENTER[0];
    const y = py - CENTER[1];
    const a = (Math.PI * (180 - 60 * orient)) / 180;
    return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

// 星形の板（外側の先端が PLATE_R）の輪郭
function platePoints(orient) {
    const points = [];
    const inner = PLATE_R / Math.sqrt(3);
    const at = (deg, r) => `${num(Math.sin(rad(deg)) * r)},${num(-Math.cos(rad(deg)) * r)}`;
    for (let k = 0; k < 6; k++) {
        // 角 k の先端（回す前は 0 が上、時計回りに60度ずつ）と、次の角との間のへこみ
        points.push(at(60 * k + 180 - 60 * orient, PLATE_R));
        points.push(at(60 * k + 30 + 180 - 60 * orient, inner));
    }
    return points.join(' ');
}

// options
//   board：穴ごとの持ち主（0 空き・1〜 席 + 1）
//   colorOf(席 + 1)：その席の駒の色（陣の番号 0〜5）を返す関数。なければ、1〜6 を 0〜5 に
//   orient：下にする陣（0〜5）
//   open：移れる穴（Set。リングで光る）。sel：選んでいる駒の穴。routes：飛ぶ道すじの線（[[穴, 穴], …]）
//   last：最後の手の道すじ（穴の並び）。hint：{ path }（おすすめの道すじ）。win：勝った陣の穴
//   anim：動いたばかりの駒の穴（動きを付ける）。goal：目印の輪を付ける穴（遊び方の図）。put：置いた穴の輪
//   trail：ほかの席の手の薄い印 [{ from, to, color }]。ghost：確定前の着き先 { path, color }（仮の駒と道すじ）
//   only：描く穴（Set）。なければ全部。tint：陣の色を穴に付けるか（既定 true）。goalCorner：ゴールとして縁取る陣（なければなし）
//   width／scale：図の大きさ（px）。className・label
export function boardSvg({ board = null, colorOf = (n) => n - 1, orient = 0, open = null, sel = -1, routes = [], last = [], hint = null, win = [], anim = -1, goal = [], put = [], only = null, tint = true, goalCorner = null, width = null, scale = 0, className = '', label = '盤', numbers = null, plate = true, trail = [], ghost = null } = {}) {
    const winSet = new Set(win);
    const goalSet = new Set(goal);
    const putSet = new Set(put);
    const holes = [];
    const pegs = [];
    const rings = [];
    const hits = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const grow = (x, y, r) => {
        minX = Math.min(minX, x - r);
        maxX = Math.max(maxX, x + r);
        minY = Math.min(minY, y - r);
        maxY = Math.max(maxY, y + r);
    };
    const goalHoles = goalCorner === null ? null : new Set(CORNERS[goalCorner]);
    for (let i = 0; i < CELLS; i++) {
        if (only && !only.has(i)) continue;
        const [x, y] = positionOf(i, orient);
        grow(x, y, 0.7);
        const corner = CORNER_OF[i];
        const owner = board?.[i] ?? 0;
        const isOpen = !!open?.has(i) && !owner;
        const campClass = tint && corner >= 0 ? ` camp camp-${corner}` : '';
        holes.push(`<circle class="hole${campClass}${goalHoles?.has(i) ? ' goal-hole' : ''}" cx="${num(x)}" cy="${num(y)}" r="${HOLE_R}"/>`);
        if (owner) {
            const color = colorOf(owner);
            const size = PEG_SIZE;
            pegs.push(`<g class="peg${anim === i ? ' moved' : ''}" data-peg="${i}"><use href="#d-${color}" x="${num(x - size / 2)}" y="${num(y - size / 2)}" width="${size}" height="${size}"/></g>`);
        }
        if (sel === i) rings.push(`<circle class="sel-ring" cx="${num(x)}" cy="${num(y)}" r="0.58"/>`);
        if (isOpen) rings.push(`<circle class="dest" cx="${num(x)}" cy="${num(y)}" r="0.34"/>`);
        if (winSet.has(i)) rings.push(`<circle class="win-ring" cx="${num(x)}" cy="${num(y)}" r="0.6"/>`);
        if (putSet.has(i)) rings.push(`<circle class="put-ring" cx="${num(x)}" cy="${num(y)}" r="0.6"/>`);
        if (goalSet.has(i)) rings.push(`<circle class="goal-ring" cx="${num(x)}" cy="${num(y)}" r="0.55"/>`);
        if (hint?.path?.at(-1) === i) rings.push(`<circle class="hint-ring" cx="${num(x)}" cy="${num(y)}" r="0.6"/>`);
        if (hint?.path?.[0] === i) rings.push(`<circle class="hint-ring from" cx="${num(x)}" cy="${num(y)}" r="0.6"/>`);
        if (numbers?.has(i)) rings.push(`<text class="num" x="${num(x)}" y="${num(y + 0.2)}" text-anchor="middle">${numbers.get(i)}</text>`);
        hits.push(`<circle class="hit${isOpen ? ' open' : ''}" data-sq="${i}" cx="${num(x)}" cy="${num(y)}" r="0.5"/>`);
    }
    const line = (path, cls) => {
        if (!path || path.length < 2) return '';
        const pts = path.map(i => positionOf(i, orient)).map(([x, y]) => `${num(x)},${num(y)}`).join(' ');
        return `<polyline class="${cls}" points="${pts}"/>`;
    };
    const routeLines = routes.map(([a, b]) => line([a, b], 'route')).join('');
    const lastLine = line(last, 'last-line');
    const lastMarks = last.length >= 2 ? [last[0], last.at(-1)].map((i, k) => {
        const [x, y] = positionOf(i, orient);
        return `<circle class="last-mark${k ? ' to' : ''}" cx="${num(x)}" cy="${num(y)}" r="${k ? 0.5 : 0.28}"/>`;
    }).join('') : '';
    const hintLine = line(hint?.path, 'hint-line');
    const trailMarks = trail.map(({ from, to, color }) => {
        const [fx, fy] = positionOf(from, orient);
        const [tx, ty] = positionOf(to, orient);
        return `<circle class="trail-from" cx="${num(fx)}" cy="${num(fy)}" r="0.2" fill="${color}"/><circle class="trail-to" cx="${num(tx)}" cy="${num(ty)}" r="0.53" stroke="${color}"/>`;
    }).join('');
    let ghostMarks = '';
    if (ghost?.path?.length >= 2) {
        const [x, y] = positionOf(ghost.path.at(-1), orient);
        ghostMarks = `${line(ghost.path, 'pend-line')}<use class="ghost-peg" href="#d-${ghost.color}" x="${num(x - PEG_SIZE / 2)}" y="${num(y - PEG_SIZE / 2)}" width="${PEG_SIZE}" height="${PEG_SIZE}"/><circle class="ghost-ring" cx="${num(x)}" cy="${num(y)}" r="0.6"/>`;
    }
    let vb;
    if (only) {
        const pad = 0.15;
        vb = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad];
    } else {
        vb = [-0.866 * PLATE_R - 0.25, -PLATE_R - 0.25, 1.732 * PLATE_R + 0.5, 2 * PLATE_R + 0.5];
    }
    const px = width || (scale ? vb[2] * scale : 0);
    const size = px ? ` style="width:${num(px)}px;height:${num(px * vb[3] / vb[2])}px"` : '';
    const base = !only && plate ? `<polygon class="plate" points="${platePoints(orient)}"/>` : '';
    return `<svg class="starboard${className ? ` ${className}` : ''}" viewBox="${vb.map(num).join(' ')}" role="group" aria-label="${label}"${size}>${base}<g class="holes">${holes.join('')}</g>${routeLines}${lastLine}${hintLine}${lastMarks}<g class="pegs">${pegs.join('')}</g>${trailMarks}${rings.join('')}${ghostMarks}<g class="hits">${hits.join('')}</g></svg>`;
}
