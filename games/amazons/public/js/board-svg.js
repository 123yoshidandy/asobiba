/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * n×n のマス（座標の1単位がマス1つ分）。左と下に、座標の名前（a〜j・1〜10）を小さく出す（plain のときは出さない）
 * 女王は <g class="queen" data-sq> に入れるので、画面はこの要素を動かして、女王が滑る動きを見せる。矢が落ちたマスは石板に矢が刺さった絵
 * すべてのマスに、押せる当たり（.hit。data-sq）を置く。押せるマスには .act を付けて、印とカーソルを出す
 */

import { ARROW, RED, WHITE, rowOf, colOf, coordName } from './rules.js';

export const M_LEFT = 0.55;
export const M_BOTTOM = 0.55;
export const M_TOP = 0.12;
export const M_RIGHT = 0.12;

const num = (v) => Math.round(v * 1000) / 1000;
const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// マス sq の中心（盤の外形の左上が原点）
export const centerOf = (sq, n, plain = false) => {
    const ml = plain ? 0.1 : M_LEFT;
    const mt = plain ? 0.1 : M_TOP;
    return [ml + colOf(sq, n) + 0.5, mt + rowOf(sq, n) + 0.5];
};

export const viewBoxOf = (n, plain = false) => (plain
    ? [0, 0, n + 0.2, n + 0.2]
    : [0, 0, n + M_LEFT + M_RIGHT, n + M_TOP + M_BOTTOM]);

const starPath = (cx, cy, r) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rad = i % 2 ? r * 0.45 : r;
        pts.push(`${num(cx + Math.cos(a) * rad)},${num(cy + Math.sin(a) * rad)}`);
    }
    return `M${pts.join('L')}Z`;
};

/**
 * options
 *   board      n*n マスの中身（0 空き／1 朱／2 白／3 矢）
 *   n          盤の大きさ
 *   selected   選んだ女王のマス（金の輪）
 *   ghost      動かす前の女王のマス（pending のとき、元の場所に薄い影と点線の枠を出す。女王は pending.to に描く）
 *   pending    { from, to, color }：動かすことにした女王（まだ盤に反映していない）
 *   movable    動かせる女王のマスの集まり（金の細い輪で知らせる）
 *   targets    女王の動き先（金の点）
 *   shots      矢の撃てるマス（赤い照準）
 *   last       最後の手 { from, to, arrow }（from に点線の枠、to に金の輪、arrow に金の点）
 *   hint       おすすめの手 { from, to, arrow }（from・to・arrow に★）
 *   burst      矢が落ちたばかりのマス（刺さる動き）
 *   mark       { sq: 'put' | 'goal' }（遊び方の図：実線の輪・点線の輪）
 *   labels     false で、座標の名前を出さない
 *   width      図の幅（px）。省くと、置き場いっぱいに広がる
 *   plain      true で、座標の余白を除いた正方形にする（遊び方の図・タイトルの絵）
 *   className・label
 */
export function boardSvg({ board, n, selected = -1, ghost = -1, pending = null, movable = new Set(), targets = new Set(), shots = new Set(), last = null, hint = null, burst = -1, mark = {}, width = 0, plain = false, className = '', label = '盤' }) {
    const [x0, y0, w, h] = viewBoxOf(n, plain);
    const tiles = [];
    const things = [];
    const marks = [];
    const top = [];      // 駒や矢の上に重ねる印
    const hits = [];
    for (let sq = 0; sq < n * n; sq++) {
        const r = rowOf(sq, n);
        const c = colOf(sq, n);
        const [cx, cy] = centerOf(sq, n, plain);
        const v = board[sq];
        const isTarget = targets.has(sq);
        const isShot = shots.has(sq);
        const isMovable = movable.has(sq);
        const act = isTarget || isShot || isMovable || sq === selected || (pending && sq === pending.to);
        tiles.push(`<rect class="tile ${(r + c) % 2 ? 'dark' : 'light'}" x="${num(cx - 0.5)}" y="${num(cy - 0.5)}" width="1" height="1"/>`);
        if (v === ARROW) {
            things.push(`<g class="stuck ${sq === burst ? 'burst' : ''}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#a-stuck" x="${num(cx - 0.47)}" y="${num(cy - 0.47)}" width=".94" height=".94"/></g>`);
            if (sq === burst) things.push(`<circle class="burst-ring" cx="${num(cx)}" cy="${num(cy)}" r=".5"/>`);
        } else if (v === RED || v === WHITE) {
            const moved = pending && sq === pending.from;
            if (!moved) {
                things.push(`<g class="queen ${sq === selected ? 'selected' : ''}" data-sq="${sq}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#q-${v === RED ? 'red' : 'white'}" x="${num(cx - 0.5)}" y="${num(cy - 0.52)}" width="1" height="1"/></g>`);
            }
        }
        if (sq === ghost || (pending && sq === pending.from)) {
            const color = pending ? pending.color : v;
            marks.push(`<rect class="from-box" x="${num(cx - 0.44)}" y="${num(cy - 0.44)}" width=".88" height=".88" rx=".12"/><g class="queen-ghost"><use href="#q-${color === RED ? 'red' : 'white'}" x="${num(cx - 0.5)}" y="${num(cy - 0.52)}" width="1" height="1"/></g>`);
        }
        if (pending && sq === pending.to) {
            things.push(`<g class="queen pending" data-sq="${sq}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#q-${pending.color === RED ? 'red' : 'white'}" x="${num(cx - 0.5)}" y="${num(cy - 0.52)}" width="1" height="1"/></g>`);
        }
        if (last) {
            if (sq === last.from) marks.push(`<rect class="last-from" x="${num(cx - 0.42)}" y="${num(cy - 0.42)}" width=".84" height=".84" rx=".1"/>`);
            if (sq === last.to) marks.push(`<circle class="last-to" cx="${num(cx)}" cy="${num(cy)}" r=".47"/>`);
            if (sq === last.arrow) top.push(`<circle class="last-arrow" cx="${num(cx)}" cy="${num(cy)}" r=".09"/>`);
        }
        if (sq === selected) marks.push(`<circle class="sel-ring" cx="${num(cx)}" cy="${num(cy)}" r=".49"/>`);
        else if (isMovable) marks.push(`<circle class="movable-ring" cx="${num(cx)}" cy="${num(cy)}" r=".46"/>`);
        if (isTarget) marks.push(`<circle class="target-dot" cx="${num(cx)}" cy="${num(cy)}" r=".16"/>`);
        if (isShot) marks.push(`<g class="shot-mark"><circle cx="${num(cx)}" cy="${num(cy)}" r=".32"/><path d="M${num(cx - 0.46)} ${num(cy)}H${num(cx + 0.46)}M${num(cx)} ${num(cy - 0.46)}V${num(cy + 0.46)}"/></g>`);
        if (mark[sq] === 'put') marks.push(`<circle class="put-ring" cx="${num(cx)}" cy="${num(cy)}" r=".47"/>`);
        if (mark[sq] === 'goal') marks.push(`<circle class="goal-ring" cx="${num(cx)}" cy="${num(cy)}" r=".47"/>`);
        if (hint && (sq === hint.from || sq === hint.to || sq === hint.arrow)) {
            marks.push(`<circle class="hint-ring" cx="${num(cx)}" cy="${num(cy)}" r=".46"/><path class="hint-star" d="${starPath(cx, cy, sq === hint.arrow ? 0.2 : 0.24)}"/>`);
        }
        hits.push(`<rect class="hit ${act ? 'act' : ''}" x="${num(cx - 0.5)}" y="${num(cy - 0.5)}" width="1" height="1" data-sq="${sq}" aria-label="${coordName(sq, n)}"/>`);
    }
    let labels = '';
    if (!plain) {
        const out = [];
        for (let c = 0; c < n; c++) out.push(`<text x="${num(M_LEFT + c + 0.5)}" y="${num(M_TOP + n + 0.4)}" text-anchor="middle">${String.fromCharCode(97 + c)}</text>`);
        for (let r = 0; r < n; r++) out.push(`<text x="${num(M_LEFT - 0.22)}" y="${num(M_TOP + r + 0.5)}" text-anchor="middle" dominant-baseline="central">${n - r}</text>`);
        labels = `<g class="coords" aria-hidden="true">${out.join('')}</g>`;
    }
    const size = width ? ` width="${width}" height="${num(width * h / w)}"` : '';
    const frame = `<rect class="frame" x="${num(centerOf(0, n, plain)[0] - 0.5 - 0.05)}" y="${num(centerOf(0, n, plain)[1] - 0.5 - 0.05)}" width="${n + 0.1}" height="${n + 0.1}" rx=".12"/>`;
    return `<svg class="amboard ${className}" viewBox="${[x0, y0, w, h].map(num).join(' ')}"${size} role="group" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${frame}${tiles.join('')}${labels}${marks.join('')}${things.join('')}${top.join('')}<g class="fly-layer"></g>${hits.join('')}</svg>`;
}
