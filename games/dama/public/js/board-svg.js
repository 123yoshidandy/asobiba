/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は 8×8 のマス。マス (行 r, 列 c) は x = c から c+1、y = r から r+1（viewBox の単位）。全部のマスを使う。見やすいように、2色を互い違いに塗る
 * 駒は、黒（玄武岩）と白（さんご）の丸い石。王（スルタン）は、石の上に金の冠が付く。丸いので、盤を回さずにどちらの席からも同じ向きで見る
 * 盤の一部だけ（rows・cols の範囲）も描ける
 */

import { N, rowOf, colOf } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const PAD = 0.1;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：マスの駒（0 空き・1 黒・2 白・3 黒の王・4 白の王の配列。なければ全部空き）。rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒のマス。targets：進める先（Map：マス → 取りか（true・false））。movable：動かせる駒（Set）。trail：選んだ駒がここまでたどったマスの並び
//   last：{ path, captured }（直前の手。通ったマスを結ぶ金の線と、取られた駒のマスの ✕）。hint：{ path }（おすすめ。最後のマスに★）。anim：動かしたばかりの駒
//   put：金の輪（図用）。goal：点線の輪（図用）。danger：危ない駒の赤い輪（図用）。arrows：[[from, to]] の矢印（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, rows = [0, N - 1], cols = [0, N - 1], selected = -1, targets = null, movable = null, trail = [], last = null, hint = null, anim = -1, put = [], goal = [], danger = [], arrows = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const X = (sq) => colOf(sq) - c0 + 0.5;
    const Y = (sq) => rowOf(sq) - r0 + 0.5;
    const inRange = (sq) => rowOf(sq) >= r0 && rowOf(sq) <= r1 && colOf(sq) >= c0 && colOf(sq) <= c1;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const takenSet = new Set(last?.captured ?? []);
    const hintPath = hint?.path ?? [];
    const hintSet = new Set(hintPath);
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * N + c;
            const cx = c - c0 + 0.5;
            const cy = r - r0 + 0.5;
            const piece = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            let under = `<rect class="sq ${(r + c) % 2 ? 'dark' : 'light'}" x="${c - c0}" y="${r - r0}" width="1" height="1"/>`;
            let inner = '';
            if (last?.path?.includes(sq)) under += `<rect class="last-sq" x="${c - c0}" y="${r - r0}" width="1" height="1"/>`;
            if (takenSet.has(sq) && !piece) inner += `<path class="taken" d="M${num(cx - 0.2)} ${num(cy - 0.2)}L${num(cx + 0.2)} ${num(cy + 0.2)}M${num(cx + 0.2)} ${num(cy - 0.2)}L${num(cx - 0.2)} ${num(cy + 0.2)}"/>`;
            if (hintSet.has(sq)) under += `<rect class="hint-from" x="${c - c0 + 0.04}" y="${r - r0 + 0.04}" width=".92" height=".92"/>`;
            if (piece) {
                const size = 0.84;
                inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${cx}px ${cy}px"><use href="#d-p${piece}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/></g>`;
                if (movable?.has(sq)) inner += `<circle class="can-ring" cx="${cx}" cy="${cy}" r=".46"/>`;
            }
            if (selected === sq) inner += `<circle class="sel-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
            if (target !== null) inner += target
                ? `<circle class="cap-ring" cx="${cx}" cy="${cy}" r=".42"/><circle class="dot cap" cx="${cx}" cy="${cy}" r=".16"/>`
                : `<circle class="dot" cx="${cx}" cy="${cy}" r=".15"/>`;
            if (putSet.has(sq)) inner += `<circle class="put-ring" cx="${cx}" cy="${cy}" r=".46"/>`;
            if (goalSet.has(sq)) inner += `<circle class="goal-ring" cx="${cx}" cy="${cy}" r=".44"/>`;
            if (dangerSet.has(sq)) inner += `<circle class="danger-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
            if (hintPath.length > 1 && hintPath.at(-1) === sq) inner += `<circle class="hint-ring" cx="${cx}" cy="${cy}" r=".46"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
            const open = target !== null;
            cells.push(`<g class="cell${open ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}">${under}${inner}<rect class="hit" x="${c - c0}" y="${r - r0}" width="1" height="1"/></g>`);
        }
    }
    const pathLine = (cls, path) => {
        const pts = path.filter(inRange);
        return pts.length > 1 ? `<polyline class="${cls}" points="${pts.map(sq => `${X(sq)},${Y(sq)}`).join(' ')}"/>` : '';
    };
    const arrowSvg = arrows.filter(([a, b]) => inRange(a) && inRange(b)).map(([a, b]) => {
        const x1 = X(a);
        const y1 = Y(a);
        const x2 = X(b);
        const y2 = Y(b);
        const len = Math.hypot(x2 - x1, y2 - y1);
        const ux = (x2 - x1) / len;
        const uy = (y2 - y1) / len;
        const ex = x2 - ux * 0.3;
        const ey = y2 - uy * 0.3;
        const head = `${num(ex)},${num(ey)} ${num(ex - ux * 0.16 - uy * 0.11)},${num(ey - uy * 0.16 + ux * 0.11)} ${num(ex - ux * 0.16 + uy * 0.11)},${num(ey - uy * 0.16 - ux * 0.11)}`;
        return `<line class="arrow" x1="${num(x1 + ux * 0.3)}" y1="${num(y1 + uy * 0.3)}" x2="${num(ex)}" y2="${num(ey)}"/><polygon class="arrow-head" points="${head}"/>`;
    }).join('');
    const vw = w + 2 * PAD;
    const vh = h + 2 * PAD;
    const px = width || (scale ? vw * scale : 0);
    const size = px ? ` style="width:${num(px)}px;height:${num(px * vh / vw)}px"` : '';
    return `<svg class="dmboard${className ? ` ${className}` : ''}" viewBox="${num(-PAD)} ${num(-PAD)} ${num(vw)} ${num(vh)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMid meet"${size}><rect class="frame" x="${num(-PAD)}" y="${num(-PAD)}" width="${num(vw)}" height="${num(vh)}" rx=".1"/><g class="cells">${cells.join('')}</g>${pathLine('last-path', last?.path ?? [])}${pathLine('trail', trail)}${arrowSvg}</svg>`;
}
