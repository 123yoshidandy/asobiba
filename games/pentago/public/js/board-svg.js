/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 6×6 の盤を、3×3 の小盤4つ（木の板）に分けて描く。小盤どうしの間に、すき間 GAP を空ける。座標の1単位がマス1つ分
 * 石は小盤のグループ（.quad）の中に入れるので、小盤ごと回せる（画面の回転アニメーションは、このグループを動かす）
 * 盤の上下の余白（MY）には、arrows のとき、小盤を回す8つのボタンを置く（上の2枚の小盤の分は上に、下の2枚の分は下に。各小盤で、左が反時計回り、右が時計回り）。
 * 左右の余白（MX）は小さくして、スマホの縦持ちで盤を大きく使う
 * 4人の盤（9×9・小盤9つ）は、盤の長さで見分ける。真ん中の小盤もあるので、回すボタンは盤の外（index.html の #xl-turn）に置く
 */

import { SIZE, QUAD, XL_SIZE, sizeOf, quadCells, quadNames, DIR_NAMES } from './rules.js';
import { STONE_KEYS } from './art.js';

export const GAP = 0.2;
export const MX = 0.3;     // 左右の余白
export const MY = 1.35;    // 上下の余白（回すボタンの置き場）
export const FULL = SIZE + GAP;

// 上の余白（4人の盤はボタンを置かないので、左右と同じ）
const topOf = (size) => (size === XL_SIZE ? MX : MY);

// マス (r, c) の中心（盤の外形の左上が MX, MY）
export const centerOf = (sq, size = SIZE) => {
    const row = Math.floor(sq / size);
    const col = sq % size;
    return [
        MX + col + 0.5 + Math.floor(col / QUAD) * GAP,
        topOf(size) + row + 0.5 + Math.floor(row / QUAD) * GAP
    ];
};

// 小盤 q の外形と中心
export const plateOf = (q, size = SIZE) => {
    const per = size / QUAD;
    const x = MX + (q % per) * (QUAD + GAP);
    const y = topOf(size) + Math.floor(q / per) * (QUAD + GAP);
    return { x, y, size: QUAD, cx: x + QUAD / 2, cy: y + QUAD / 2 };
};

// 回すボタンの位置：上の小盤は上の余白、下の小盤は下の余白。同じ小盤の2つは、左が反時計回り・右が時計回り
const BUTTONS = [[0, 'ccw'], [0, 'cw'], [1, 'ccw'], [1, 'cw'], [2, 'ccw'], [2, 'cw'], [3, 'ccw'], [3, 'cw']];

export const buttonPosition = (quad, dir) => {
    const p = plateOf(quad);
    return [p.cx + (dir === 'cw' ? 0.82 : -0.82), quad < 2 ? MY / 2 : MY + FULL + MY / 2];
};

export const turnLabel = (quad, dir, size = SIZE) => `${quadNames(size)[quad]}の小盤を${DIR_NAMES[dir]}に回す`;

const num = (v) => Math.round(v * 1000) / 1000;
const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/**
 * options
 *   board      36マスの石（0 空き／1 黒／2 白）。4人の盤は81マス（3 赤・4 青も）
 *   open       押せる空きマスの集まり（hover の影と、押せる印）
 *   pending    置くことにしたマス { sq, color }（まだ盤に反映していない石。半透明で見せる）
 *   arrows     true で、回す8つのボタンを出す
 *   hintTurn   おすすめの回し方 { quad, dir }（そのボタンを金で囲む）
 *   lastCell   最後に置いた石のマス（白い点）
 *   lastQuad   最後に回した小盤（金の細い枠）
 *   hint       おすすめの置くマス（金の輪と★）
 *   winLines   5つ並んだ石 [{ color, cells }]（金の輪）
 *   put        置く場所の印の輪（遊び方の図）
 *   goal       点線の輪（遊び方の図）
 *   pop        置いたばかりの石（はねて現れる）
 *   width      図の幅（px）。省くと、置き場いっぱいに広がる
 *   plain      true で、ボタンの余白を除いた正方形にする（遊び方の図・タイトルの絵）
 *   className・label
 */
export function boardSvg({ board, open = new Set(), pending = null, arrows = false, hintTurn = null, lastCell = -1, lastQuad = -1, hint = -1, winLines = [], put = [], goal = [], pop = -1, width = 0, plain = false, className = '', label = '盤' }) {
    const size = sizeOf(board);
    const winCells = new Set(winLines.flatMap(l => l.cells));
    const quads = quadCells(size).map((list, q) => {
        const p = plateOf(q, size);
        const cells = list.map(sq => {
            const [x, y] = centerOf(sq, size);
            const stone = board[sq];
            const isOpen = open.has(sq);
            const parts = [`<circle class="hole" cx="${num(x)}" cy="${num(y)}" r=".43" fill="url(#g-hole)"/>`];
            if (stone) {
                parts.push(`<g class="stone-g ${sq === pop ? 'pop' : ''}" style="transform-origin:${num(x)}px ${num(y)}px"><use href="#d-${STONE_KEYS[stone]}" x="${num(x - 0.4)}" y="${num(y - 0.4)}" width=".8" height=".8"/></g>`);
            }
            if (pending && pending.sq === sq && !stone) {
                parts.push(`<g class="stone-g pending"><use href="#d-${STONE_KEYS[pending.color]}" x="${num(x - 0.4)}" y="${num(y - 0.4)}" width=".8" height=".8"/></g><circle class="put-ring" cx="${num(x)}" cy="${num(y)}" r=".47"/>`);
            }
            if (isOpen && !stone) parts.push(`<circle class="ghost" cx="${num(x)}" cy="${num(y)}" r=".38"/>`);
            if (sq === lastCell && stone) parts.push(`<circle class="last" cx="${num(x)}" cy="${num(y)}" r=".09"/>`);
            if (winCells.has(sq)) parts.push(`<circle class="win-ring" cx="${num(x)}" cy="${num(y)}" r=".47"/>`);
            if (put.includes(sq)) parts.push(`<circle class="put-ring" cx="${num(x)}" cy="${num(y)}" r=".47"/>`);
            if (goal.includes(sq)) parts.push(`<circle class="goal-ring" cx="${num(x)}" cy="${num(y)}" r=".47"/>`);
            if (sq === hint) parts.push(`<circle class="hint-ring" cx="${num(x)}" cy="${num(y)}" r=".47"/><path class="hint-star" d="${starPath(x, y, 0.2)}"/>`);
            if (isOpen) parts.push(`<circle class="hit" cx="${num(x)}" cy="${num(y)}" r=".5" data-sq="${sq}" role="button" aria-label="${Math.floor(sq / size) + 1}行${sq % size + 1}列に置く"/>`);
            return `<g class="cell ${isOpen ? 'open' : ''}">${parts.join('')}</g>`;
        }).join('');
        return `<g class="quad ${q === lastQuad ? 'last-quad' : ''}" data-quad="${q}" style="transform-origin:${num(p.cx)}px ${num(p.cy)}px"><rect class="plate" x="${num(p.x - 0.07)}" y="${num(p.y - 0.07)}" width="${QUAD + 0.14}" height="${QUAD + 0.14}" rx=".22" fill="url(#g-plate)"/>${cells}</g>`;
    }).join('');
    const buttons = arrows && size === SIZE ? BUTTONS.map(([q, dir]) => {
        const [x, y] = buttonPosition(q, dir);
        const rec = hintTurn && hintTurn.quad === q && hintTurn.dir === dir;
        return `<g class="turn-btn ${rec ? 'recommended' : ''}" data-quad="${q}" data-dir="${dir}" role="button" tabindex="0" aria-label="${turnLabel(q, dir)}">`
            + `<circle class="turn-hit" cx="${num(x)}" cy="${num(y)}" r=".62"/><circle class="turn-bg" cx="${num(x)}" cy="${num(y)}" r=".5"/>`
            + `<use href="#i-${dir}" x="${num(x - 0.36)}" y="${num(y - 0.36)}" width=".72" height=".72"/></g>`;
    }).join('') : '';
    // plain：板だけが収まる正方形。ふつう：上下にボタンの余白をとった縦長
    const top = topOf(size);
    const full = size + (size / QUAD - 1) * GAP;
    const box = plain ? [MX - 0.15, top - 0.15, full + 0.3, full + 0.3] : [0, 0, full + MX * 2, full + top * 2];
    const dims = width ? ` width="${width}" height="${num(width * box[3] / box[2])}"` : '';
    return `<svg class="pgboard ${className}" viewBox="${box.map(num).join(' ')}"${dims} role="group" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${quads}${buttons}</svg>`;
}

// 星（ヒントの印）
function starPath(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rad = i % 2 ? r * 0.45 : r;
        pts.push(`${num(cx + Math.cos(a) * rad)},${num(cy + Math.sin(a) * rad)}`);
    }
    return `M${pts.join('L')}Z`;
}
