/**
 * 三角の盤（options.board: 'trigon'）の駒と盤の決まり（DOM に依存しない）
 *
 * 盤は正三角形のマスが並ぶ六角形。マスは (x, y) で表し、y は上からの段、x は段の中で左からの順。
 * 盤の配列は 幅×段 の長方形で、六角形の外は OFF。1辺 side が 9（486マス。2人・4人）と 8（384マス。3人）
 * 盤の上のマスは (x + y + side) が奇数なら上向き（▲）、偶数なら下向き（▼）
 * 駒の形は、(x + y) が偶数のマスが上向き。置くときは (x + y + side) が奇数になる位置だけ（向きが合うように）
 */

import { PIECES } from './pieces.js';

export const OFF = -2;

// 22個の駒（1〜6マス、合わせて110マス）。'x.y' がマス
const SHAPES = {
    t1: '0.0',
    t2: '0.0 0.1',
    t3: '0.0 0.1 1.1',
    t4a: '0.0 0.1 1.1 1.2',
    t4b: '0.0 0.1 1.1 2.1',
    t4c: '1.0 2.0 3.0 2.1',
    t5a: '0.0 0.1 1.1 0.2 1.2',
    t5b: '0.0 0.1 1.1 1.2 2.2',
    t5c: '0.0 0.1 1.1 2.1 1.2',
    t5d: '0.0 1.0 0.1 1.1 2.1',
    t6a: '0.0 0.1 1.1 0.2 1.2 0.3',
    t6b: '0.0 0.1 1.1 0.2 1.2 2.2',
    t6c: '0.0 0.1 1.1 1.2 2.2 2.3',
    t6d: '0.0 0.1 1.1 1.2 2.2 3.2',
    t6e: '0.0 0.1 1.1 2.1 0.2 1.2',
    t6f: '0.0 0.1 1.1 2.1 1.2 2.2',
    t6g: '0.0 0.1 1.1 2.1 3.1 3.2',
    t6h: '0.0 1.0 0.1 1.1 2.1 1.2',
    t6i: '0.0 1.0 0.1 1.1 2.1 3.1',
    t6j: '0.0 1.0 2.0 0.1 1.1 2.1',
    t6k: '0.0 1.0 2.0 3.0 1.1 2.1',
    t6l: '1.0 2.0 3.0 1.1 2.1 3.1'
};

export const TRI_ORDER = Object.keys(SHAPES);

const shapeUp = (x, y) => ((x + y) & 1) === 0;

// 左上に寄せる。上向き・下向きが変わらないように、ずらす量の和は偶数にする
function normalize(cells) {
    let dx = Math.min(...cells.map(([x]) => x));
    const dy = Math.min(...cells.map(([, y]) => y));
    if ((dx + dy) & 1) dx -= 1;
    return cells.map(([x, y]) => [x - dx, y - dy]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

// マスの重心を整数の座標（横は辺の半分、縦は段の高さの 1/3）にして、回したり裏返したりする
const mapCells = (cells, f) => cells.map(([x, y]) => {
    const [u, v] = f(x, 3 * y + (shapeUp(x, y) ? 2 : 1));
    return [u, Math.floor(v / 3)];
});

// 向き 0〜11：t % 6 が右回り（60度ずつ）、t >= 6 なら先に左右を裏返す
export function transformTri(cells, t) {
    let out = t >= 6 ? mapCells(cells, (u, v) => [-u, v]) : cells;
    for (let r = 0; r < t % 6; r++) out = mapCells(out, (u, v) => [(u - v) / 2, (3 * u + v) / 2]);
    return normalize(out);
}

export const TRI_PIECES = Object.fromEntries(TRI_ORDER.map(key => {
    const cells = normalize(SHAPES[key].split(' ').map(s => s.split('.').map(Number)));
    const orientations = Array.from({ length: 12 }, (_, t) => transformTri(cells, t));
    const seen = new Set();
    const distinct = [];
    orientations.forEach((o, t) => {
        const id = JSON.stringify(o);
        if (!seen.has(id)) {
            seen.add(id);
            distinct.push(t);
        }
    });
    return [key, { key, size: cells.length, cells, orientations, distinct }];
}));

export const pieceOf = (key) => PIECES[key] ?? TRI_PIECES[key];

// 画面の「回す」「裏返す」（見たままを右に60度・左右に反転）
export const rotateTri = (t) => (t < 6 ? (t + 1) % 6 : 6 + ((t + 1) % 6));
export const flipTri = (t) => (t < 6 ? 6 + ((6 - t) % 6) : (12 - t) % 6);

// ---- 盤 ----

function buildGeometry(side) {
    const width = 4 * side - 1;
    const height = 2 * side;
    const length = width * height;
    const onBoard = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return false;
        const min = side - Math.min(y, height - 1 - y) - 1;
        return x >= min && x < width - min;
    };
    const isUp = (x, y) => ((x + y + side) & 1) === 1;
    // 頂点（横は辺の半分の単位、縦は段の境目）
    const vertices = (x, y) => (isUp(x, y) ? [[x + 1, y], [x, y + 1], [x + 2, y + 1]] : [[x, y], [x + 2, y], [x + 1, y + 1]]);
    const edges = [];    // 辺で接するマス
    const corners = [];  // 頂点だけで接するマス
    const atVertex = new Map();
    for (let i = 0; i < length; i++) {
        const x = i % width;
        const y = Math.floor(i / width);
        if (!onBoard(x, y)) continue;
        vertices(x, y).forEach(([vx, vy]) => {
            const id = `${vx},${vy}`;
            if (!atVertex.has(id)) atVertex.set(id, []);
            atVertex.get(id).push(i);
        });
    }
    for (let i = 0; i < length; i++) {
        const x = i % width;
        const y = Math.floor(i / width);
        if (!onBoard(x, y)) continue;
        const next = [[x - 1, y], [x + 1, y], [x, isUp(x, y) ? y + 1 : y - 1]].filter(([nx, ny]) => onBoard(nx, ny)).map(([nx, ny]) => ny * width + nx);
        edges[i] = next;
        corners[i] = [...new Set(vertices(x, y).flatMap(([vx, vy]) => atVertex.get(`${vx},${vy}`)))].filter(j => j !== i && !next.includes(j));
    }
    // 開始点（上から時計回りの6か所。向かい合う点は番号が3つ違う）
    const starts = side === 9
        ? [[17, 3], [25, 6], [25, 11], [17, 14], [9, 11], [9, 6]]
        : [[15, 2], [23, 5], [23, 10], [15, 13], [7, 10], [7, 5]];
    return { side, width, height, length, onBoard, isUp, vertices, edges, corners, starts };
}

const BY_SIDE = { 8: buildGeometry(8), 9: buildGeometry(9) };
export const triGeometry = (side) => BY_SIDE[side];
// 盤の配列の長さから（三角の盤でなければ undefined）
export const triOfBoard = (board) => (board.length === BY_SIDE[9].length ? BY_SIDE[9] : board.length === BY_SIDE[8].length ? BY_SIDE[8] : undefined);
export const emptyTriBoard = (side) => {
    const g = BY_SIDE[side];
    return Array.from({ length: g.length }, (_, i) => (g.onBoard(i % g.width, Math.floor(i / g.width)) ? -1 : OFF));
};

// starts：その色の最初の駒が覆える開始点（省くと、空いている開始点のどれでも）
export function triCanPlace(g, board, color, cells, first, starts = g.starts) {
    let corner = false;
    for (const [x, y] of cells) {
        if (!g.onBoard(x, y)) return false;
        const i = y * g.width + x;
        if (board[i] !== -1) return false;
        for (const j of g.edges[i]) if (board[j] === color) return false;
        if (first) {
            if (starts.some(([sx, sy]) => sx === x && sy === y)) corner = true;
        } else if (!corner) {
            for (const j of g.corners[i]) if (board[j] === color) { corner = true; break; }
        }
    }
    return corner;
}

export function triProblem(g, board, color, cells, first, starts) {
    if (triCanPlace(g, board, color, cells, first, starts)) return null;
    if (cells.some(([x, y]) => !g.onBoard(x, y) || board[y * g.width + x] !== -1)) return '重なっています';
    if (cells.some(([x, y]) => g.edges[y * g.width + x].some(j => board[j] === color))) return '辺が接しています';
    return first ? '開始点を覆います' : '角で接していません';
}

export function triAnchors(g, board, color, first, starts = g.starts) {
    if (first) return starts.filter(([x, y]) => board[y * g.width + x] === -1).map(([x, y]) => [x, y]);
    const out = [];
    for (let i = 0; i < g.length; i++) {
        if (board[i] !== -1) continue;
        if (g.edges[i].some(j => board[j] === color)) continue;
        if (g.corners[i].some(j => board[j] === color)) out.push([i % g.width, Math.floor(i / g.width)]);
    }
    return out;
}

export function triLegalMoves(g, board, color, pieces, first, { limit = Infinity, only = null, starts } = {}) {
    const moves = [];
    const seen = new Set();
    const points = triAnchors(g, board, color, first, starts);
    for (const piece of only ? pieces.filter(p => only.includes(p)) : pieces) {
        for (const orient of TRI_PIECES[piece].distinct) {
            const shape = TRI_PIECES[piece].orientations[orient];
            for (const [ax, ay] of points) {
                for (const [cx, cy] of shape) {
                    const x = ax - cx;
                    const y = ay - cy;
                    if (((x + y + g.side) & 1) !== 1) continue;
                    const id = `${piece}:${orient}:${x}:${y}`;
                    if (seen.has(id)) continue;
                    seen.add(id);
                    if (triCanPlace(g, board, color, shape.map(([px, py]) => [x + px, y + py]), first, starts)) {
                        moves.push({ piece, orient, x, y });
                        if (moves.length >= limit) return moves;
                    }
                }
            }
        }
    }
    return moves;
}

// 盤の中央からの隔たり（辺の長さを1とする）
export function triReach(g, x, y) {
    const h = Math.sqrt(3) / 2;
    return Math.hypot((x + 1) / 2 - (g.width + 1) / 4, (y + (g.isUp(x, y) ? 2 / 3 : 1 / 3) - g.height / 2) * h);
}

// ---- 絵 ----

// 三角1マスの頂点（横は辺の半分を1、縦は段の高さを √3 とする）
export function trianglePoints(x, y, up) {
    const r = Math.sqrt(3);
    const pts = up ? [[x + 1, y * r], [x, (y + 1) * r], [x + 2, (y + 1) * r]] : [[x, y * r], [x + 2, y * r], [x + 1, (y + 1) * r]];
    return pts.map(([px, py]) => `${px},${+py.toFixed(3)}`).join(' ');
}

// 色だけに頼らない印（四角の盤と同じ：青は無地、黄は丸、赤は三角、緑は横棒）。三角の重心に置き、CSS が色に合う1つだけを出す
export function triMarks(x, y, up) {
    const cx = x + 1;
    const cy = +((y + (up ? 2 / 3 : 1 / 3)) * Math.sqrt(3)).toFixed(3);
    return [
        ['yellow', `M${cx - 0.3},${cy}a.3,.3 0 1,0 .6,0a.3,.3 0 1,0 -.6,0z`],
        ['red', `M${cx},${+(cy - 0.4).toFixed(3)}l.44,.66h-.88z`],
        ['green', `M${cx - 0.42},${+(cy - 0.13).toFixed(3)}h.84v.26h-.84z`]
    ].map(([color, d]) => `<path class="mk mk-${color}" d="${d}"/>`).join('');
}

// 駒の小さな絵（half：辺の半分の画面上の長さ）
export function triPieceSvg(piece, orient, color, half = 4.6) {
    const cells = TRI_PIECES[piece].orientations[orient];
    const minX = Math.min(...cells.map(([x]) => x));
    const w = Math.max(...cells.map(([x]) => x)) - minX + 2;
    const h = (Math.max(...cells.map(([, y]) => y)) + 1) * Math.sqrt(3);
    return `<svg class="piece-svg c-${color}" width="${+(w * half).toFixed(1)}" height="${+(h * half).toFixed(1)}" viewBox="${minX} 0 ${w} ${+h.toFixed(3)}" aria-hidden="true">${cells.map(([x, y]) => `<polygon points="${trianglePoints(x, y, shapeUp(x, y))}"/>`).join('')}</svg>`;
}
