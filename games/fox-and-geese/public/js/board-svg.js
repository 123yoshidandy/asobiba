/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 十字の33点の盤。点 (行 r, 列 c) の中心は x = c+0.5、y = r+0.5（viewBox の単位。1点＝1×1）。点どうしは線でつなぐ（斜めの盤は斜めの線も）
 * 盤の一部だけ（rows・cols の範囲）も描ける
 */

import { SIZE, POINTS, topology, normalizeVariant } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const SYMBOL = { 1: 'goose', 2: 'fox' };

const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   variant：'ortho'（縦横の線）か 'diag'（斜めの線あり）。board：点の駒（0 空き・1 がちょう・2 きつね。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒の点。targets：動かせる先（Map：点 → 取る駒の数）。movable：動かせる駒（Set）。path：飛び越えの途中の点（並び）
//   last：{ from, to, captured }（直前の手。取られた駒の点に ✕）。hint：{ from, to }（おすすめ）。win：決め手の点。anim：動かしたばかりの駒
//   put：金の輪（図用）。goal：点線の輪（図用）。danger：赤い輪（図用）。
//   width：画面の幅（px）。scale：1点あたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ variant = 'ortho', board = null, rows = [0, SIZE - 1], cols = [0, SIZE - 1], selected = -1, targets = null, movable = null, path = [], last = null, hint = null, win = -1, anim = -1, put = [], goal = [], danger = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    variant = normalizeVariant(variant);
    const t = topology(variant);
    const pad = 0.2;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const inRange = (sq) => { const r = Math.floor(sq / SIZE); const c = sq % SIZE; return r >= r0 && r <= r1 && c >= c0 && c <= c1; };
    const pos = (sq) => [num((sq % SIZE) - c0 + 0.5), num(Math.floor(sq / SIZE) - r0 + 0.5)];
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const pathSet = new Set(path);
    const takenSet = new Set(last?.captured ?? []);
    const pts = POINTS.filter(inRange);
    // 木の盤（点のまわりの四角を重ねて十字の形にする）と、縁
    const wood = pts.map(sq => { const [x, y] = pos(sq); return `<rect x="${num(x - 0.5)}" y="${num(y - 0.5)}" width="1" height="1"/>`; }).join('');
    const rim = pts.map(sq => { const [x, y] = pos(sq); return `<rect x="${num(x - 0.5 - 0.14)}" y="${num(y - 0.5 - 0.14)}" width="${1.28}" height="${1.28}" rx=".1"/>`; }).join('');
    const lines = t.edges.filter(([a, b]) => inRange(a) && inRange(b)).map(([a, b]) => {
        const [x1, y1] = pos(a);
        const [x2, y2] = pos(b);
        return `M${x1} ${y1}L${x2} ${y2}`;
    }).join('');
    const cells = [];
    for (const sq of pts) {
        const [cx, cy] = pos(sq);
        const piece = board?.[sq] ?? 0;
        const target = targets?.has(sq) ? targets.get(sq) : null;
        let mark = '';
        let inner = '';
        if (last && (last.from === sq || last.to === sq)) mark += `<circle class="last-sq" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (takenSet.has(sq) && !piece) mark += `<path class="taken" d="M${num(cx - 0.2)} ${num(cy - 0.2)}L${num(cx + 0.2)} ${num(cy + 0.2)}M${num(cx + 0.2)} ${num(cy - 0.2)}L${num(cx - 0.2)} ${num(cy + 0.2)}"/>`;
        if (pathSet.has(sq)) mark += `<circle class="path-sq" cx="${cx}" cy="${cy}" r=".2"/>`;
        if (hint && hint.from === sq) mark += `<circle class="hint-from" cx="${cx}" cy="${cy}" r=".46"/>`;
        if (!piece) mark += `<circle class="pt" cx="${cx}" cy="${cy}" r=".09"/>`;
        if (piece) {
            const size = piece === 2 ? 0.9 : 0.8;
            inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${cx}px ${cy}px"><use href="#d-${SYMBOL[piece]}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/></g>`;
            if (movable?.has(sq)) inner += `<circle class="can-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
        }
        if (selected === sq) inner += `<circle class="sel-ring" cx="${cx}" cy="${cy}" r=".48"/>`;
        if (target !== null) inner += target ? `<circle class="cap-ring" cx="${cx}" cy="${cy}" r=".44"/><circle class="dot cap" cx="${cx}" cy="${cy}" r=".18"/>` : `<circle class="dot" cx="${cx}" cy="${cy}" r=".18"/>`;
        if (win === sq) inner += `<circle class="win-ring" cx="${cx}" cy="${cy}" r=".5"/>`;
        if (putSet.has(sq)) inner += `<circle class="put-ring" cx="${cx}" cy="${cy}" r=".46"/>`;
        if (goalSet.has(sq)) inner += `<circle class="goal-ring" cx="${cx}" cy="${cy}" r=".44"/>`;
        if (dangerSet.has(sq)) inner += `<circle class="danger-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (hint && hint.to === sq) inner += `<circle class="hint-ring" cx="${cx}" cy="${cy}" r=".46"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
        cells.push(`<g class="cell${target !== null ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}"><circle class="hit" cx="${cx}" cy="${cy}" r=".5"/>${mark}${inner}</g>`);
    }
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="fgboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}"${size}><g class="rim">${rim}</g><g class="wood">${wood}</g><path class="lines" d="${lines}"/><g class="cells">${cells.join('')}</g></svg>`;
}
