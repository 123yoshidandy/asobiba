/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は 6×6 の木の盤（市松の濃淡）。マス (行 r, 列 c) は x = c、y = r の1×1（viewBox の単位）
 * 盤の上に、2本のループ（内側の輪は赤い実線、外側の輪は青い破線）を、マスの中心を通る線と隅の円弧で描く
 * 駒は丸い石（黒と白）。駒・印は上の層に描き、押した位置は下の層のマスが受ける（駒の層は pointer-events なし）
 */

import { N, loopPathD } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：マスの駒（0 空き・1 先手（黒）・2 後手（白）の配列。なければ全部空き）
//   selected：選んだ駒のマス。targets：動かせる先（Map：マス → 取る駒の数）。movable：動かせる駒（Set）
//   last：{ from, to, captured }（直前の手。動かす前と後のマスに色）。hint：{ from, to }（おすすめ）。anim：動かしたばかりの駒
//   route：取る動きが通るマス（図用。小さな金の点）。loops：ループを描くか（既定は描く）
//   put：いま動かした先などの金の輪（図用）。goal：次に動く先などの点線の輪（図用）。danger：危ない駒の赤い輪（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, loops = true, selected = -1, targets = null, movable = null, last = null, hint = null, anim = -1, route = [], put = [], goal = [], danger = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.12;
    const w = N;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const routeSet = new Set(route);
    const squares = [];
    const over = [];
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            const sq = r * N + c;
            const x = c;
            const y = r;
            const piece = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            const cx = x + 0.5;
            const cy = y + 0.5;
            squares.push(`<g class="cell${target !== null ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}"><rect class="sq ${(r + c) % 2 ? 'dk' : 'lt'}" x="${x}" y="${y}" width="1" height="1"/></g>`);
            let inner = '';
            if (last && (last.from === sq || last.to === sq)) inner += `<rect class="last-sq" x="${x}" y="${y}" width="1" height="1"/>`;
            if (hint && hint.from === sq) inner += `<rect class="hint-from" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92"/>`;
            if (routeSet.has(sq)) inner += `<circle class="route" cx="${num(cx)}" cy="${num(cy)}" r=".1"/>`;
            if (piece) {
                const size = 0.78;
                inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#d-p${piece}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/></g>`;
                if (movable?.has(sq)) inner += `<rect class="can-ring" x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".16"/>`;
            }
            if (selected === sq) inner += `<rect class="sel-ring" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92" rx=".14"/>`;
            if (target !== null) inner += target ? `<rect class="cap-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><circle class="dot cap" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>` : `<circle class="dot" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>`;
            if (putSet.has(sq)) inner += `<rect class="put-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (goalSet.has(sq)) inner += `<rect class="goal-ring" x="${x + 0.08}" y="${y + 0.08}" width=".84" height=".84" rx=".14"/>`;
            if (dangerSet.has(sq)) inner += `<rect class="danger-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (hint && hint.to === sq) inner += `<rect class="hint-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
            if (inner) over.push(inner);
        }
    }
    const loopSvg = loops ? `<g class="loops" pointer-events="none"><path class="loop l0" d="${loopPathD(1)}"/><path class="loop l1" d="${loopPathD(2)}"/></g>` : '';
    const px = width || (scale ? w * scale : 0);
    const ph = N + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="skboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMin meet"${size}><rect class="frame" x="${-pad}" y="${-pad}" width="${num(w + 2 * pad)}" height="${num(ph)}" rx=".1"/><g class="cells">${squares.join('')}</g>${loopSvg}<g class="over" pointer-events="none">${over.join('')}</g></svg>`;
}
