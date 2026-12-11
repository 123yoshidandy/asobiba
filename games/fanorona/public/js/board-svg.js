/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 9列×5行の交点の盤。点 (行 r, 列 c) の中心は x = c+0.5、y = r+0.5（viewBox の単位。1点＝1×1）。点どうしは線でつなぐ（斜めの線は偶数の点どうし）
 * 盤の一部だけ（rows・cols の範囲）も描ける
 */

import { COLS, ROWS, CELLS, EDGES } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const SYMBOL = { 1: 'white', 2: 'black' };

const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：点の駒（0 空き・1 白・2 黒。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒の点。targets：動かせる先（Map：点 → 取る駒の数）。movable：動かせる駒（Set）。path：連続して取る途中で通った点（並び）
//   last：{ from, to, captured }（直前の番。取られた駒の点に ✕）。hint：{ from, to }（おすすめ）。anim：動かしたばかりの駒
//   capA・capW：取られる駒の点（接近・後退。選ぶ前の見せ方）。put：金の輪（図用）。goal：点線の輪（図用）。danger：赤い輪（図用）。lines：太く描く線（図用。[[点, 点]]）
//   width：画面の幅（px）。scale：1点あたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, rows = [0, ROWS - 1], cols = [0, COLS - 1], selected = -1, targets = null, movable = null, path = [], last = null, hint = null, anim = -1, capA = [], capW = [], put = [], goal = [], danger = [], lines: bold = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.28;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const inRange = (sq) => { const r = Math.floor(sq / COLS); const c = sq % COLS; return r >= r0 && r <= r1 && c >= c0 && c <= c1; };
    const pos = (sq) => [num((sq % COLS) - c0 + 0.5), num(Math.floor(sq / COLS) - r0 + 0.5)];
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const capASet = new Set(capA);
    const capWSet = new Set(capW);
    const pathSet = new Set(path);
    const takenSet = new Set(last?.captured ?? []);
    const pts = [];
    for (let sq = 0; sq < CELLS; sq++) if (inRange(sq)) pts.push(sq);
    const seg = ([a, b]) => {
        const [x1, y1] = pos(a);
        const [x2, y2] = pos(b);
        return `M${x1} ${y1}L${x2} ${y2}`;
    };
    const lineD = EDGES.filter(([a, b]) => inRange(a) && inRange(b)).map(seg).join('');
    const boldD = bold.filter(([a, b]) => inRange(a) && inRange(b)).map(seg).join('');
    const cells = [];
    for (const sq of pts) {
        const [cx, cy] = pos(sq);
        const piece = board?.[sq] ?? 0;
        const target = targets?.has(sq) ? targets.get(sq) : null;
        let mark = '';
        let inner = '';
        if (last && (last.from === sq || last.to === sq)) mark += `<circle class="last-sq" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (takenSet.has(sq) && !piece) mark += `<path class="taken" d="M${num(cx - 0.2)} ${num(cy - 0.2)}L${num(cx + 0.2)} ${num(cy + 0.2)}M${num(cx + 0.2)} ${num(cy - 0.2)}L${num(cx - 0.2)} ${num(cy + 0.2)}"/>`;
        if (pathSet.has(sq)) mark += `<circle class="path-sq" cx="${cx}" cy="${cy}" r=".13"/>`;
        if (hint && hint.from === sq) mark += `<circle class="hint-from recommended" cx="${cx}" cy="${cy}" r=".46"/>`;
        if (!piece) mark += `<circle class="pt" cx="${cx}" cy="${cy}" r=".07"/>`;
        if (piece) {
            const size = 0.82;
            inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${cx}px ${cy}px"><use href="#d-${SYMBOL[piece]}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/></g>`;
            if (movable?.has(sq)) inner += `<circle class="can-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
        }
        if (selected === sq) inner += `<circle class="sel-ring" cx="${cx}" cy="${cy}" r=".48"/>`;
        if (target !== null) inner += target ? `<circle class="cap-ring" cx="${cx}" cy="${cy}" r=".44"/><circle class="dot cap" cx="${cx}" cy="${cy}" r=".16"/>` : `<circle class="dot" cx="${cx}" cy="${cy}" r=".16"/>`;
        if (capASet.has(sq)) inner += `<circle class="cap-a" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (capWSet.has(sq)) inner += `<circle class="cap-w" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (putSet.has(sq)) inner += `<circle class="put-ring" cx="${cx}" cy="${cy}" r=".46"/>`;
        if (goalSet.has(sq)) inner += `<circle class="goal-ring" cx="${cx}" cy="${cy}" r=".44"/>`;
        if (dangerSet.has(sq)) inner += `<circle class="danger-ring" cx="${cx}" cy="${cy}" r=".47"/>`;
        if (hint && hint.to === sq) inner += `<circle class="hint-ring recommended" cx="${cx}" cy="${cy}" r=".46"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
        cells.push(`<g class="cell${target !== null ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}"><circle class="hit" cx="${cx}" cy="${cy}" r=".5"/>${mark}${inner}</g>`);
    }
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    const frame = `<rect x="${num(-pad)}" y="${num(-pad)}" width="${num(w + 2 * pad)}" height="${num(ph)}" rx=".22"/>`;
    return `<svg class="fgboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}"${size}><g class="wood">${frame}</g><path class="lines" d="${lineD}"/>${boldD ? `<path class="lines bold" d="${boldD}"/>` : ''}<g class="cells">${cells.join('')}</g></svg>`;
}
