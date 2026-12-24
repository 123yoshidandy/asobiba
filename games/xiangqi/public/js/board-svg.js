/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 駒は交点に置く。交点 (行 r, 列 c) は x = c、y = r（viewBox の単位）。格子は、河（r=4 と r=5 のあいだ）で縦線を切り、九宮に斜めの線を引く
 * flip：自分の駒が下に来るように、盤を 180° 回して描く（黒を選んだとき）。格子は 180° 回しても同じ形なので、駒と印の位置だけを回す
 * 盤の一部だけ（rows・cols の範囲）も描ける（遊び方の図）。切り口では線を端まで延ばす
 */

import { COLS, ROWS } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;
const PAD = 0.62;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// 格子の線（盤全体の形。切り取りは viewBox が行う）
function gridLines() {
    const d = [];
    for (let r = 0; r < ROWS; r++) d.push(`M0 ${r}H${COLS - 1}`);
    d.push(`M0 0V${ROWS - 1}M${COLS - 1} 0V${ROWS - 1}`);
    for (let c = 1; c < COLS - 1; c++) d.push(`M${c} 0V4M${c} 5V${ROWS - 1}`);
    // 九宮の斜め
    d.push('M3 0L5 2M5 0L3 2M3 7L5 9M5 7L3 9');
    return `<path class="grid" d="${d.join('')}"/>`;
}

// 炮・兵の位置の印（四隅のかぎ型）。盤の端の側は引かない
function marks() {
    const points = [];
    for (const c of [1, 7]) for (const r of [2, 7]) points.push([c, r]);
    for (const c of [0, 2, 4, 6, 8]) for (const r of [3, 6]) points.push([c, r]);
    const g = 0.09;
    const l = 0.17;
    const d = [];
    for (const [c, r] of points) {
        for (const sx of [-1, 1]) {
            if ((c === 0 && sx < 0) || (c === COLS - 1 && sx > 0)) continue;
            for (const sy of [-1, 1]) d.push(`M${num(c + sx * g)} ${num(r + sy * (g + l))}V${num(r + sy * g)}H${num(c + sx * (g + l))}`);
        }
    }
    return `<path class="mark" d="${d.join('')}"/>`;
}

// options
//   board：交点の駒（番号の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   flip：180° 回す（盤全体のときだけ）
//   selected：選んだ駒のマス。targets：動かせる先（Map：マス → 取るなら true）。movable：動かせる駒（Set）
//   last：{ from, to }（直前の手）。hint：{ from, to }（おすすめ）。check：王手をかけられた将のマス。mate：詰まされた将のマス
//   hidden：伏せ駒のマス（番号の並び。裏の絵で描く）
//   anim：動かしたばかりの駒。put：いま動かした先などの金の輪（図用）。goal：次に動く先などの点線の輪（図用）。cross：塞がれた点の×（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class。river：河の字を描くか
export function boardSvg({ board = null, rows = [0, ROWS - 1], cols = [0, COLS - 1], flip = false, selected = -1, targets = null, movable = null, last = null, hint = null, check = -1, mate = -1, anim = -1, put = [], goal = [], cross = [], width = null, scale = 0, className = '', label = '盤', river = true, hidden = null } = {}) {
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const full = r0 === 0 && r1 === ROWS - 1 && c0 === 0 && c1 === COLS - 1;
    const turn = flip && full;
    const place = (r, c) => (turn ? [COLS - 1 - c, ROWS - 1 - r] : [c, r]);
    const backSet = new Set(hidden ?? []);
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const crossSet = new Set(cross);
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * COLS + c;
            const [x, y] = place(r, c);
            const p = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            let under = '';
            let over = '';
            if (last && last.to === sq) under += `<circle class="last-to" cx="${x}" cy="${y}" r=".5"/>`;
            if (last && last.from === sq) under += `<circle class="last-from" cx="${x}" cy="${y}" r=".42"/>`;
            if (hint && hint.from === sq) under += `<circle class="hint-from" cx="${x}" cy="${y}" r=".5"/>`;
            if (check === sq) under += `<circle class="check-ring" cx="${x}" cy="${y}" r=".56"/>`;
            if (mate === sq) under += `<circle class="mate-ring" cx="${x}" cy="${y}" r=".56"/>`;
            if (p) over += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${x}px ${y}px">${backSet.has(sq) ? '<title>伏せ駒</title>' : ''}<use href="#d-${backSet.has(sq) ? 'b' : ''}${p}" x="${num(x - 0.46)}" y="${num(y - 0.46)}" width=".92" height=".92"/></g>`;
            if (p && movable?.has(sq)) over += `<circle class="can-ring" cx="${x}" cy="${y}" r=".5"/>`;
            if (selected === sq) over += `<circle class="sel-ring" cx="${x}" cy="${y}" r=".5"/>`;
            if (target !== null) over += target ? `<circle class="cap-ring" cx="${x}" cy="${y}" r=".5"/>` : `<circle class="dot" cx="${x}" cy="${y}" r=".15"/>`;
            if (putSet.has(sq)) over += `<circle class="put-ring" cx="${x}" cy="${y}" r=".5"/>`;
            if (goalSet.has(sq)) over += `<circle class="goal-ring" cx="${x}" cy="${y}" r=".4"/>`;
            if (crossSet.has(sq)) over += `<path class="cross" d="M${num(x - 0.3)} ${num(y - 0.3)}L${num(x + 0.3)} ${num(y + 0.3)}M${num(x + 0.3)} ${num(y - 0.3)}L${num(x - 0.3)} ${num(y + 0.3)}"/>`;
            if (hint && hint.to === sq) over += `<circle class="hint-ring" cx="${x}" cy="${y}" r=".5"/><polygon class="hint-star" points="${starPoints(x, y, 0.3, 0.13)}"/>`;
            cells.push(`<g class="pt${target !== null ? ' open' : ''}${p ? ' filled' : ''}" data-sq="${sq}"><rect class="hit" x="${num(x - 0.5)}" y="${num(y - 0.5)}" width="1" height="1"/>${under}${over}</g>`);
        }
    }
    const w = c1 - c0 + 2 * PAD;
    const h = r1 - r0 + 2 * PAD;
    const vx = c0 - PAD;
    const vy = r0 - PAD;
    const px = width || (scale ? (c1 - c0 + 1) * scale : 0);
    const size = px ? ` style="width:${num(px)}px;height:${num(px * h / w)}px"` : '';
    const text = river ? `<g class="river" aria-hidden="true"><text x="1.9" y="4.5">楚 河</text><text x="6.1" y="4.5">漢 界</text></g>` : '';
    return `<svg class="xqboard${className ? ` ${className}` : ''}" viewBox="${num(vx)} ${num(vy)} ${num(w)} ${num(h)}" role="group" aria-label="${label}"${size}><rect class="wood" x="${num(vx - 1)}" y="${num(vy - 1)}" width="${num(w + 2)}" height="${num(h + 2)}"/>${gridLines()}${marks()}${text}<g class="cells">${cells.join('')}</g></svg>`;
}
