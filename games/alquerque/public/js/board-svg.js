/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は 5×5 の格子の交点。点 (行 r, 列 c) は x = c、y = r（viewBox の単位）。縦横の線は全部の点に、斜めの線は (r+c) が偶数の点に引く
 * 駒は、黒（玄武岩）と白（さんご）の丸い石。丸いので、盤を回さずにどちらの席からも同じ向きで見る。盤の一部だけ（rows・cols の範囲）も描ける
 */

import { N, STEP_TO, rowOf, colOf } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const PAD = 0.62;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：点の駒（0 空き・1 黒・2 白の配列。なければ全部空き）。rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒の点。targets：進める先（Map：点 → 取りか（true・false））。movable：動かせる駒（Set）。trail：選んだ駒がここまでたどった点の並び
//   last：{ path, captured }（直前の手。通った点を結ぶ金の線と、取られた駒の点の ✕）。hint：{ path }（おすすめ。最後の点に★）。anim：動かしたばかりの駒
//   put：金の輪（図用）。goal：点線の輪（図用）。danger：危ない駒の赤い輪（図用）。arrows：[[from, to]] の矢印（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, rows = [0, N - 1], cols = [0, N - 1], selected = -1, targets = null, movable = null, trail = [], last = null, hint = null, anim = -1, put = [], goal = [], danger = [], arrows = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const X = (sq) => colOf(sq) - c0;
    const Y = (sq) => rowOf(sq) - r0;
    const inRange = (sq) => rowOf(sq) >= r0 && rowOf(sq) <= r1 && colOf(sq) >= c0 && colOf(sq) <= c1;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const takenSet = new Set(last?.captured ?? []);
    const hintPath = hint?.path ?? [];
    const hintSet = new Set(hintPath);
    const lines = [];
    for (let sq = 0; sq < N * N; sq++) {
        if (!inRange(sq)) continue;
        for (const to of STEP_TO[sq]) {
            if (to > sq && inRange(to)) lines.push(`M${X(sq)} ${Y(sq)}L${X(to)} ${Y(to)}`);
        }
    }
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * N + c;
            const cx = c - c0;
            const cy = r - r0;
            const piece = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            let under = '';
            let inner = '';
            if (last?.path?.includes(sq)) under += `<circle class="last-sq" cx="${cx}" cy="${cy}" r=".5"/>`;
            if (takenSet.has(sq) && !piece) inner += `<path class="taken" d="M${num(cx - 0.2)} ${num(cy - 0.2)}L${num(cx + 0.2)} ${num(cy + 0.2)}M${num(cx + 0.2)} ${num(cy - 0.2)}L${num(cx - 0.2)} ${num(cy + 0.2)}"/>`;
            if (hintSet.has(sq)) under += `<circle class="hint-from" cx="${cx}" cy="${cy}" r=".5"/>`;
            if (!piece) under += `<circle class="pt" cx="${cx}" cy="${cy}" r=".06"/>`;
            if (piece) {
                const size = 0.82;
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
            cells.push(`<g class="cell${open ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}">${under}${inner}<circle class="hit" cx="${cx}" cy="${cy}" r=".5"/></g>`);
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
    const vw = w - 1 + 2 * PAD;
    const vh = h - 1 + 2 * PAD;
    const px = width || (scale ? (w - 1 + 2 * PAD) * scale : 0);
    const size = px ? ` style="width:${num(px)}px;height:${num(px * vh / vw)}px"` : '';
    return `<svg class="aqboard${className ? ` ${className}` : ''}" viewBox="${num(-PAD)} ${num(-PAD)} ${num(vw)} ${num(vh)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMid meet"${size}><rect class="frame" x="${num(-PAD)}" y="${num(-PAD)}" width="${num(vw)}" height="${num(vh)}" rx=".16"/><rect class="face" x="${num(-PAD + 0.08)}" y="${num(-PAD + 0.08)}" width="${num(vw - 0.16)}" height="${num(vh - 0.16)}" rx=".1"/><path class="grid" d="${lines.join('')}"/>${pathLine('last-path', last?.path ?? [])}${pathLine('trail', trail)}<g class="cells">${cells.join('')}</g>${arrowSvg}</svg>`;
}
