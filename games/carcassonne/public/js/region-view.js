/**
 * 盤上の道・都市・草原・修道院を調べる道具：押した場所の要素、領域の重ね描き、持ち主と点の説明
 * DOM に依存しない（文字列を返すだけ）。盤面はビューから組み直す
 */

import { Board, majority, regionPoints } from './board.js';
import { KIND_NAMES } from './tiles.js';

const CENTER = [50, 50];
const CORNERS = [[0, 0], [100, 0], [100, 100], [0, 100]];
const SIDE_MID = [[50, 0], [100, 50], [50, 100], [0, 50]];
// 半辺の両端（北の西寄りから時計回り）
const HALF_ENDS = CORNERS.flatMap((corner, side) => [[corner, SIDE_MID[side]], [SIDE_MID[side], CORNERS[(side + 1) % 4]]]);
const SPOT_RADIUS = 15;   // コマの位置の近くは、その要素
const ROAD_HALF = 13;     // 道の線からこの距離までは、道

export function boardFrom(cells) {
    const board = new Board();
    cells.forEach(c => board.place(c.x, c.y, c.type, c.rot, c.meeple));
    return board;
}

// 点 (px, py) と、中心から辺の中点までの線との距離
function distanceToRoad(px, py, side) {
    const [mx, my] = SIDE_MID[side];
    const dx = mx - 50, dy = my - 50;
    const t = Math.max(0, Math.min(1, ((px - 50) * dx + (py - 50) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - 50 - dx * t, py - 50 - dy * t);
}

// タイルの中の点 (px, py)（0〜100）にある要素の番号
export function featureAt(shape, px, py) {
    const near = shape.features.findIndex(f => Math.hypot(px - f.spot[0], py - f.spot[1]) <= SPOT_RADIUS
        || (f.kind === 'monastery' && Math.hypot(px - f.spot[0], py - f.spot[1]) <= SPOT_RADIUS + 8));
    if (near >= 0) return near;
    const road = shape.features.findIndex(f => f.kind === 'road' && f.sides.some(s => distanceToRoad(px, py, s) <= ROAD_HALF));
    if (road >= 0) return road;
    const dx = px - 50, dy = py - 50;
    const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    const feature = shape.sideFeature[side];
    if (feature !== null && shape.features[feature].kind === 'city') return feature;
    // 辺の前半（時計回りの手前）か後半か
    const half = 2 * side + ([dx > 0, dy > 0, dx < 0, dy < 0][side] ? 1 : 0);
    return shape.halfFeature[half] ?? 0;
}

const polygon = (x, y, points) => `<polygon class="region-fill" points="${points.map(([px, py]) => `${x * 100 + px},${y * 100 + py}`).join(' ')}"/>`;
const line = (x, y, [ax, ay]) => `<line class="region-road" x1="${x * 100 + 50}" y1="${y * 100 + 50}" x2="${x * 100 + ax}" y2="${y * 100 + ay}"/>`;

// 領域のつながり全体を光らせる SVG
export function regionOverlay(region) {
    if (region.kind === 'monastery') {
        return [...region.cells].map(key => {
            const [x, y] = key.split(',').map(Number);
            return polygon(x, y, CORNERS);
        }).join('');
    }
    return region.nodes.map(({ cell, feature }) => {
        const f = cell.shape.features[feature];
        if (f.kind === 'road') return f.sides.map(s => line(cell.x, cell.y, SIDE_MID[s])).join('');
        if (f.kind === 'city') return f.sides.map(s => polygon(cell.x, cell.y, [CENTER, CORNERS[s], CORNERS[(s + 1) % 4]])).join('');
        return f.halves.map(h => polygon(cell.x, cell.y, [CENTER, ...HALF_ENDS[h]])).join('');
    }).join('');
}

// 領域の説明：種類・大きさ・今の点・開いている辺・持ち主
export function regionSummary(board, region, players) {
    const kind = KIND_NAMES[region.kind];
    const parts = [];
    if (region.kind === 'field') {
        const cities = board.completedCitiesOf(region);
        parts.push(`${kind}：完成した都市${cities}つで${regionPoints(region, { completedCities: cities })}点`);
    } else if (region.kind === 'monastery') {
        parts.push(region.complete ? `${kind}：完成` : `${kind}：周り${region.surround}/8・今${regionPoints(region)}点`);
    } else {
        const size = `${region.cells.size}枚${region.shields ? `・紋章${region.shields}` : ''}`;
        parts.push(region.complete ? `${kind} ${size}：完成` : `${kind} ${size}：今${regionPoints(region)}点・開いた辺${region.open}`);
    }
    const owners = majority(region.meeples);
    if (region.meeples.length === 0) parts.push('コマなし');
    else {
        const count = seat => region.meeples.filter(m => m.seat === seat).length;
        parts.push(`持ち主 ${owners.map(s => `${players[s].name}${count(s) > 1 ? `×${count(s)}` : ''}`).join('・')}`);
    }
    return parts.join('／');
}
