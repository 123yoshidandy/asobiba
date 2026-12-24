/**
 * 碁盤の形の盤（19×19 の交点）を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 交点 (行 r, 列 c) は x = c、y = r（1マスが1単位）。盤の一部だけ（rows・cols の範囲）も描ける（遊び方の図）
 * 押すところ：交点ごとの 1×1 の透明な四角（data-sq）。石のある交点にも付けるので、「そこには石があります」と知らせられる
 */

import { SIZE, cellOf, rowLabel, colLabel } from './rules.js';

const STARS = [3, 9, 15];
const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：交点の石（0 空き・1 黒・2 白の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   open：押せる交点（Set）。ホバーで石の影が出る（影の色は --ghost）。pending：仮に置いた交点（仮置き。次の色の薄い石と金の輪）
//   win：5つ並んだ石（金の輪）。last：最後に置いた石。hint：おすすめ。fading：いま取られた石 [{ sq, color }]（消えていく）。anim：置いたばかりの石（ぽんと出る）
//   taken：直前の手で石が取られた交点（薄い点線の丸とバツ）
//   put：いま置いた石（金の輪）。goal：次に置くところなどの印（点線の輪）。mark：印を付ける交点（赤いバツ）。forbid：置けない範囲 { rows: [r0, r1], cols: [c0, c1] }（斜線の四角）
//   pendingColor：仮置きの石の色
//   labels：縁に列と行の名前を書く（既定は盤全体のときだけ）
//   width：画面の幅（px）。scale：1単位あたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, rows = [0, SIZE - 1], cols = [0, SIZE - 1], open = null, pending = -1, pendingColor = 1, win = [], last = -1, hint = -1, fading = [], taken = [], anim = -1, put = [], goal = [], mark = [], forbid = null, labels = null, width = null, scale = 0, className = '', label = '盤' } = {}) {
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const full = r0 === 0 && r1 === SIZE - 1 && c0 === 0 && c1 === SIZE - 1;
    const showLabels = labels ?? full;
    // 範囲の端が盤の端でなければ、線を半マス先まで伸ばす（途中で切った図）
    const lx0 = c0 === 0 ? 0 : c0 - 0.5;
    const lx1 = c1 === SIZE - 1 ? SIZE - 1 : c1 + 0.5;
    const ly0 = r0 === 0 ? 0 : r0 - 0.5;
    const ly1 = r1 === SIZE - 1 ? SIZE - 1 : r1 + 0.5;
    const pad = showLabels ? 1.3 : 0.75;
    const x0 = lx0 - pad;
    const y0 = ly0 - pad;
    const w = lx1 - lx0 + 2 * pad;
    const h = ly1 - ly0 + 2 * pad;
    const winSet = new Set(win);
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const markSet = new Set(mark);
    const takenSet = new Set(taken);
    const fadeMap = new Map(fading.map(f => [f.sq, f.color]));
    const parts = [];
    parts.push(`<rect class="wood" x="${num(x0)}" y="${num(y0)}" width="${num(w)}" height="${num(h)}" rx="0.5"/>`);
    // 線
    let lines = '';
    for (let r = r0; r <= r1; r++) lines += `M${num(lx0)} ${r}H${num(lx1)}`;
    for (let c = c0; c <= c1; c++) lines += `M${c} ${num(ly0)}V${num(ly1)}`;
    parts.push(`<path class="grid" d="${lines}"/>`);
    // 星（盤の星の位置。縁は少し太く）
    const stars = [];
    for (const r of STARS) for (const c of STARS) if (r >= r0 && r <= r1 && c >= c0 && c <= c1) stars.push(`<circle class="star" cx="${c}" cy="${r}" r="0.16"/>`);
    parts.push(stars.join(''));
    if (forbid) {
        const [fr0, fr1] = forbid.rows;
        const [fc0, fc1] = forbid.cols;
        parts.push(`<rect class="forbid" x="${fc0 - 0.5}" y="${fr0 - 0.5}" width="${fc1 - fc0 + 1}" height="${fr1 - fr0 + 1}"/>`);
    }
    if (showLabels) {
        const t = [];
        for (let c = c0; c <= c1; c++) {
            t.push(`<text class="coord" x="${c}" y="${num(ly0 - 0.55)}" text-anchor="middle">${colLabel(c)}</text>`);
            t.push(`<text class="coord" x="${c}" y="${num(ly1 + 0.98)}" text-anchor="middle">${colLabel(c)}</text>`);
        }
        for (let r = r0; r <= r1; r++) {
            t.push(`<text class="coord" x="${num(lx0 - 0.7)}" y="${num(r + 0.2)}" text-anchor="middle">${rowLabel(r)}</text>`);
            t.push(`<text class="coord" x="${num(lx1 + 0.7)}" y="${num(r + 0.2)}" text-anchor="middle">${rowLabel(r)}</text>`);
        }
        parts.push(t.join(''));
    }
    // 交点
    const size = 0.94;
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = cellOf(r, c);
            const color = board?.[sq] ?? 0;
            const isOpen = !!open?.has(sq) && !color;
            let inner = '';
            if (isOpen) inner += `<circle class="ghost" cx="${c}" cy="${r}" r="0.44"/>`;
            if (color) {
                inner += `<g class="stone-g${anim === sq ? ' pop' : ''}" style="transform-origin:${c}px ${r}px"><use href="#d-${color === 1 ? 'black' : 'white'}" x="${num(c - size / 2)}" y="${num(r - size / 2)}" width="${size}" height="${size}"/>${last === sq ? `<circle class="last" cx="${c}" cy="${r}" r="0.13"/>` : ''}</g>`;
            } else if (fadeMap.has(sq)) {
                inner += `<g class="stone-g fade" style="transform-origin:${c}px ${r}px"><use href="#d-${fadeMap.get(sq) === 1 ? 'black' : 'white'}" x="${num(c - size / 2)}" y="${num(r - size / 2)}" width="${size}" height="${size}"/></g>`;
            }
            if (takenSet.has(sq) && !color) inner += `<g class="taken"><circle cx="${c}" cy="${r}" r="0.38"/><path d="M${num(c - 0.13)} ${num(r - 0.13)}L${num(c + 0.13)} ${num(r + 0.13)}M${num(c + 0.13)} ${num(r - 0.13)}L${num(c - 0.13)} ${num(r + 0.13)}"/></g>`;
            if (pending === sq && !color) inner += `<g class="pending"><use href="#d-${pendingColor === 1 ? 'black' : 'white'}" x="${num(c - size / 2)}" y="${num(r - size / 2)}" width="${size}" height="${size}"/><circle class="pending-ring" cx="${c}" cy="${r}" r="0.62"/></g>`;
            if (winSet.has(sq)) inner += `<circle class="win-ring" cx="${c}" cy="${r}" r="0.64"/>`;
            if (putSet.has(sq)) inner += `<circle class="put-ring" cx="${c}" cy="${r}" r="0.64"/>`;
            if (goalSet.has(sq)) inner += `<circle class="goal-ring" cx="${c}" cy="${r}" r="0.46"/>`;
            if (markSet.has(sq)) inner += `<path class="x-mark" d="M${num(c - 0.3)} ${num(r - 0.3)}L${num(c + 0.3)} ${num(r + 0.3)}M${num(c + 0.3)} ${num(r - 0.3)}L${num(c - 0.3)} ${num(r + 0.3)}"/>`;
            if (hint === sq) inner += `<circle class="hint-ring" cx="${c}" cy="${r}" r="0.6"/><polygon class="hint-star" points="${starPoints(c, r, 0.38, 0.16)}"/>`;
            cells.push(`<g class="cell${isOpen ? ' open' : ''}${color ? ' filled' : ''}" data-sq="${sq}"><rect class="hit" x="${c - 0.5}" y="${r - 0.5}" width="1" height="1"/>${inner}</g>`);
        }
    }
    parts.push(`<g class="cells">${cells.join('')}</g>`);
    const px = width || (scale ? w * scale : 0);
    const style = px ? ` style="width:${num(px)}px;height:${num(px * h / w)}px"` : '';
    return `<svg class="pboard${className ? ` ${className}` : ''}" viewBox="${num(x0)} ${num(y0)} ${num(w)} ${num(h)}" role="group" aria-label="${label}"${style}>${parts.join('')}</svg>`;
}
