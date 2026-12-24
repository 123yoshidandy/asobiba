/**
 * 駒の山の簡単な物理（DOM に依存しない）
 * 使うのは四則演算と平方根だけなので、同じ操作なら、どの端末でも同じ結果になる
 *
 * 駒は半径 R の円として扱い、z の大きい駒が上に重なる。指で引く駒は、刻みごとに指の位置へ動く
 * - 引く駒の上に乗っている駒は、いっしょに運ばれる。ほかの駒にも支えられていれば、その分だけ小さい
 * - 引く駒の下にある駒は、こすれて少し動く。速く引くほど、どちらも大きく動く
 * ほかの駒が、引き始めの位置から LIMIT より大きく動いたら「崩れ」
 */

export const BOARD = 320;          // 盤の一辺
export const R = 20;               // 駒の半径
export const TICK_MS = 40;         // 指の位置を読む刻み
export const LIMIT = 4;            // これより大きく動いたら崩れ
export const SAFE_SPEED = 3;       // 1刻みでこれより遅ければ、そっと引いたことになる
const FAST_SPEED = 14;
const TOUCH = R * 1.8;             // 中心がこれより近ければ、重なっている
const SUBSTEP = 4;

export const distance = (ax, ay, bx, by) => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
export const overlap = (a, b) => Math.max(0, 1 - distance(a.x, a.y, b.x, b.y) / TOUCH);
export const isOutside = (x, y) => x < 0 || y < 0 || x > BOARD || y > BOARD;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v) => Math.round(v * 100) / 100;

// 道すじは [x, y, dx, dy, …]（最初の位置と、刻みごとの差）にして、記録を小さくする
export const encodePath = (points) => points.flatMap(([x, y], i) => (i ? [x - points[i - 1][0], y - points[i - 1][1]] : [x, y]));
export function decodePath(path) {
    const points = [];
    for (let i = 0, x = 0, y = 0; i + 1 < path.length; i += 2) points.push([x += path[i], y += path[i + 1]]);
    return points;
}

// 引き始める。pieces は写して使う（元は変えない）
export function startDrag(pieces, id) {
    const copy = pieces.filter(p => !p.out).map(p => ({ ...p })).sort((a, b) => a.z - b.z);
    const held = copy.find(p => p.id === id);
    if (!held) return null;
    return { pieces: copy, held, start: new Map(copy.map(p => [p.id, [p.x, p.y]])), status: 'moving', max: 0, shaken: [] };
}

function substep(drag, dx, dy, speed) {
    const { pieces, held } = drag;
    const moves = new Map([[held, [dx, dy]]]);
    for (const piece of pieces) {
        if (piece === held) continue;
        // 下にある駒の動きを、重なりの大きさで平均して受ける
        let weight = 0;
        let sx = 0;
        let sy = 0;
        let carried = false;
        for (const below of pieces) {
            if (below.z >= piece.z) break;
            const w = overlap(piece, below);
            if (!w) continue;
            weight += w;
            const move = moves.get(below);
            if (move) {
                carried = true;
                sx += move[0] * w;
                sy += move[1] * w;
            }
        }
        let mx = 0;
        let my = 0;
        if (carried) {
            const grip = (0.55 + 0.3 * speed) * Math.min(1, weight * 2.5) / weight;
            mx = sx * grip;
            my = sy * grip;
        }
        // 引く駒の下にある駒は、こすれて動く
        if (piece.z < held.z) {
            const w = overlap(piece, held);
            mx += dx * w * (0.25 + 0.6 * speed);
            my += dy * w * (0.25 + 0.6 * speed);
        }
        if (mx || my) moves.set(piece, [mx, my]);
    }
    for (const [piece, [mx, my]] of moves) {
        piece.x += mx;
        piece.y += my;
        if (piece !== held) {
            piece.x = clamp(piece.x, 0, BOARD);
            piece.y = clamp(piece.y, 0, BOARD);
        }
    }
}

// 1刻み進める（指の位置 tx, ty は、引く駒の中心の行き先）。状態は moving・fail（崩れ）・taken（盤の外へ出た）
export function stepDrag(drag, tx, ty) {
    if (drag.status !== 'moving') return drag.status;
    const { held } = drag;
    const total = distance(held.x, held.y, tx, ty);
    const speed = clamp((total - SAFE_SPEED) / (FAST_SPEED - SAFE_SPEED), 0, 1);
    const count = Math.max(1, Math.ceil(total / SUBSTEP));
    const dx = (tx - held.x) / count;
    const dy = (ty - held.y) / count;
    for (let i = 0; i < count && drag.status === 'moving'; i++) {
        substep(drag, dx, dy, speed);
        for (const piece of drag.pieces) {
            if (piece === held) continue;
            const [x, y] = drag.start.get(piece.id);
            const moved = distance(piece.x, piece.y, x, y);
            drag.max = Math.max(drag.max, moved);
            if (moved > LIMIT) drag.shaken.push(piece.id);
        }
        if (drag.shaken.length) drag.status = 'fail';
        else if (isOutside(held.x, held.y)) drag.status = 'taken';
    }
    return drag.status;
}

// 引く道すじ（刻みごとの行き先）を、最後まで動かす
export function runDrag(pieces, id, path) {
    const drag = startDrag(pieces, id);
    if (!drag) return null;
    for (const [x, y] of decodePath(path)) if (stepDrag(drag, x, y) !== 'moving') break;
    return drag;
}

// 動かした結果を、元の駒に書き戻す
export function applyDrag(pieces, drag) {
    const moved = new Map(drag.pieces.map(p => [p.id, p]));
    return pieces.map((p) => {
        const after = moved.get(p.id);
        if (!after) return p;
        if (after.id === drag.held.id && drag.status === 'taken') return { ...p, out: true };
        return { ...p, x: clamp(round(after.x), 0, BOARD), y: clamp(round(after.y), 0, BOARD) };
    });
}
