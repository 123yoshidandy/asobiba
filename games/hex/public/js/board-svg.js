/**
 * 六角形の盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 六角形は頂点が上のもの（幅 √3、高さ 2）。(行 r, 列 c) の中心は x = √3(c + r/2) + √3/2、y = 1.5r + 1（行が下がるごとに半マス右へずれる菱形）
 * rotated：縦長の画面で盤を大きく使うため、x と y を入れ替えて描く（盤を斜めの線で折り返した向き。つながり方は変わらない）。
 *   赤の辺（上下）は左右に、青の辺（左右）は上下に見える
 * 盤の一部だけ（rows・cols の範囲）も描ける。盤の端にあたる辺には、赤（上下）・青（左右）の太い線を引く
 * 三角の盤（rules.js）は、段ごとに半マスずつ左へ広がる。3つの辺はどちらの色のものでもないので、金の線を引く
 */

import { geometryOf } from './rules.js';

const S3 = Math.sqrt(3);
const HALF = S3 / 2;
const SHRINK = 0.96;   // マスの間にすき間を空ける

export const centerOf = (r, c, geo = null) => [S3 * (c + (geo?.shape === 'triangle' ? (geo.size - 1 - r) / 2 : r / 2)) + HALF, 1.5 * r + 1];

const vertex = (r, c, name, geo) => {
    const [x, y] = centerOf(r, c, geo);
    return { T: [x, y - 1], UR: [x + HALF, y - 0.5], LR: [x + HALF, y + 0.5], B: [x, y + 1], LL: [x - HALF, y + 0.5], UL: [x - HALF, y - 0.5] }[name];
};

// 盤の端の辺の折れ線（回す前の座標）。[色, 点の並び]
function edgeLines([r0, r1], [c0, c1], geo) {
    const SIZE = geo.size;
    const lines = [];
    if (geo.shape === 'triangle') {
        const at = (r, c, name) => vertex(r, c, name, geo);
        const rows = Array.from({ length: SIZE }, (_, i) => i);
        lines.push(['gold', [...rows].reverse().flatMap(r => [at(r, 0, 'LL'), at(r, 0, 'UL'), at(r, 0, 'T')])]);
        lines.push(['gold', rows.flatMap(r => [at(r, r, 'T'), at(r, r, 'UR'), at(r, r, 'LR')])]);
        lines.push(['gold', [...rows.flatMap(c => [at(SIZE - 1, c, 'LL'), at(SIZE - 1, c, 'B')]), at(SIZE - 1, SIZE - 1, 'LR')]]);
        return lines;
    }
    if (r0 === 0) {
        const pts = [];
        for (let c = c0; c <= c1; c++) pts.push(vertex(0, c, 'UL'), vertex(0, c, 'T'));
        pts.push(vertex(0, c1, 'UR'));
        lines.push(['red', pts]);
    }
    if (r1 === SIZE - 1) {
        const pts = [];
        for (let c = c0; c <= c1; c++) pts.push(vertex(SIZE - 1, c, 'LL'), vertex(SIZE - 1, c, 'B'));
        pts.push(vertex(SIZE - 1, c1, 'LR'));
        lines.push(['red', pts]);
    }
    if (c0 === 0) {
        const pts = [];
        for (let r = r0; r <= r1; r++) pts.push(vertex(r, 0, 'UL'), vertex(r, 0, 'LL'));
        pts.push(vertex(r1, 0, 'B'));
        lines.push(['blue', pts]);
    }
    if (c1 === SIZE - 1) {
        const pts = [vertex(r0, SIZE - 1, 'T')];
        for (let r = r0; r <= r1; r++) pts.push(vertex(r, SIZE - 1, 'UR'), vertex(r, SIZE - 1, 'LR'));
        pts.push(vertex(r1, SIZE - 1, 'B'));
        lines.push(['blue', pts]);
    }
    return lines;
}

const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：マスの石（0 空き・1 赤・2 青の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   rotated：x と y を入れ替える
//   open：押せるマス（Set）。ホバーで石の影が出る。win：つないだ石のマス（金の輪を付ける）。last：最後に置いたマス。hint：おすすめのマス
//   put：いま置いた石（金の輪）。goal：次に置くマスなどの印（点線の輪）。anim：置いたばかりの石（ぽんと出る）
//   width：画面の幅（px）。scale：1単位あたりの px（width のかわりに、マスの大きさをそろえたいとき）。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, rows = null, cols = null, rotated = false, open = null, win = [], last = -1, hint = -1, draft = -1, draftColor = 1, put = [], goal = [], anim = -1, width = null, scale = 0, className = '', label = '盤' } = {}) {
    const geo = geometryOf(board);
    rows ??= [0, geo.size - 1];
    cols ??= [0, geo.size - 1];
    const T = rotated ? ([x, y]) => [y, x] : (p) => p;
    const pad = 0.5;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const grow = (p) => {
        const [x, y] = T(p);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    };
    const pts = (list) => list.map(p => T(p)).map(([x, y]) => `${num(x)},${num(y)}`).join(' ');
    const winSet = new Set(win);
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const cells = [];
    for (let r = rows[0]; r <= rows[1]; r++) {
        for (let c = cols[0]; c <= cols[1]; c++) {
            if (!geo.has(r, c)) continue;
            const sq = geo.index(r, c);
            const [cx, cy] = centerOf(r, c, geo);
            const corners = [[0, -1], [HALF, -0.5], [HALF, 0.5], [0, 1], [-HALF, 0.5], [-HALF, -0.5]].map(([dx, dy]) => [cx + dx * SHRINK, cy + dy * SHRINK]);
            corners.forEach(grow);
            const [tx, ty] = T([cx, cy]);
            const color = board?.[sq] ?? 0;
            const isOpen = !!open?.has(sq) && !color;
            let inner = '';
            if (isOpen) inner += `<circle class="ghost" cx="${num(tx)}" cy="${num(ty)}" r="0.62"/>`;
            if (color) {
                const size = 1.5;
                inner += `<g class="stone-g${anim === sq ? ' pop' : ''}" style="transform-origin:${num(tx)}px ${num(ty)}px"><use href="#d-${color === 1 ? 'red' : 'blue'}" x="${num(tx - size / 2)}" y="${num(ty - size / 2)}" width="${size}" height="${size}"/>${last === sq ? `<circle class="last" cx="${num(tx)}" cy="${num(ty)}" r="0.16"/>` : ''}</g>`;
            }
            if (draft === sq && !color) inner += `<use class="draft-stone" href="#d-${draftColor === 1 ? 'red' : 'blue'}" x="${num(tx - 0.75)}" y="${num(ty - 0.75)}" width="1.5" height="1.5"/><circle class="goal-ring" cx="${num(tx)}" cy="${num(ty)}" r="0.82"/>`;
            if (winSet.has(sq)) inner += `<circle class="win-ring" cx="${num(tx)}" cy="${num(ty)}" r="0.86"/>`;
            if (putSet.has(sq)) inner += `<circle class="put-ring" cx="${num(tx)}" cy="${num(ty)}" r="0.86"/>`;
            if (goalSet.has(sq)) inner += `<circle class="goal-ring" cx="${num(tx)}" cy="${num(ty)}" r="0.6"/>`;
            if (hint === sq) inner += `<circle class="hint-ring" cx="${num(tx)}" cy="${num(ty)}" r="0.82"/><polygon class="hint-star" points="${starPoints(tx, ty, 0.5, 0.21)}"/>`;
            cells.push(`<g class="cell${isOpen ? ' open' : ''}${color ? ' filled' : ''}" data-sq="${sq}"><polygon class="hex" points="${pts(corners)}"/>${inner}</g>`);
        }
    }
    const lines = edgeLines(rows, cols, geo);
    lines.forEach(([, list]) => list.forEach(grow));
    const edges = lines.map(([color, list]) => `<polyline class="edge edge-${color}" points="${pts(list)}"/>`).join('');
    const x0 = minX - (lines.length ? pad : 0.05);
    const y0 = minY - (lines.length ? pad : 0.05);
    const w = maxX - minX + 2 * (lines.length ? pad : 0.05);
    const h = maxY - minY + 2 * (lines.length ? pad : 0.05);
    const px = width || (scale ? w * scale : 0);
    const size = px ? ` style="width:${num(px)}px;height:${num(px * h / w)}px"` : '';
    return `<svg class="hexboard${className ? ` ${className}` : ''}" viewBox="${num(x0)} ${num(y0)} ${num(w)} ${num(h)}" role="group" aria-label="${label}"${size}>${edges}<g class="cells">${cells.join('')}</g></svg>`;
}
