/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は 8×8 の木の盤（市松の濃淡）。マス (行 r, 列 c) は x = c、y = r の1×1（viewBox の単位）。盤の一部だけ（rows・cols の範囲）も描ける
 * 駒は丸い石（黒と白）。隣り合う同じ色の駒は、細い線でつないで見せる（連結が目標なので、つながり具合が見える）
 */

import { N } from './rules.js';

const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   board：マスの駒（0 空き・1 先手（黒）・2 後手（白）の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒のマス。targets：動かせる先（Map：マス → 取る駒の数）。movable：動かせる駒（Set）
//   last：{ from, to, captured }（直前の手。動かす前と後のマスに色）。hint：{ from, to }（おすすめ）。anim：動かしたばかりの駒
//   links：隣り合う同じ色の駒をつなぐ線を描くか（既定は描く）
//   lose：動かすと相手の勝ちになる先（Set。×の印）
//   put：いま動かした先などの金の輪（図用）。goal：次に動く先などの点線の輪（図用）。danger：危ない駒の赤い輪（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, links = true, rows = [0, N - 1], cols = [0, N - 1], selected = -1, targets = null, movable = null, lose = null, last = null, hint = null, anim = -1, put = [], goal = [], danger = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.12;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * N + c;
            const x = c - c0;
            const y = r - r0;
            const piece = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            const cx = x + 0.5;
            const cy = y + 0.5;
            let inner = '';
            let mark = '';
            if (last && (last.from === sq || last.to === sq)) mark += `<rect class="last-sq" x="${x}" y="${y}" width="1" height="1"/>`;
            if (hint && hint.from === sq) mark += `<rect class="hint-from" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92"/>`;
            if (piece) {
                const size = 0.86;
                inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#d-p${piece}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/></g>`;
                if (movable?.has(sq)) inner += `<rect class="can-ring" x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".16"/>`;
            }
            if (selected === sq) inner += `<rect class="sel-ring" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92" rx=".14"/>`;
            if (target !== null) inner += target ? `<rect class="cap-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><circle class="dot cap" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>` : `<circle class="dot" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>`;
            if (lose?.has(sq)) {
                const cross = `M${num(cx - 0.26)} ${num(cy - 0.26)}L${num(cx + 0.26)} ${num(cy + 0.26)}M${num(cx + 0.26)} ${num(cy - 0.26)}L${num(cx - 0.26)} ${num(cy + 0.26)}`;
                inner += `<path class="lose-halo" d="${cross}"/><path class="lose-x" d="${cross}"/>`;
            }
            if (putSet.has(sq)) inner += `<rect class="put-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (goalSet.has(sq)) inner += `<rect class="goal-ring" x="${x + 0.08}" y="${y + 0.08}" width=".84" height=".84" rx=".14"/>`;
            if (dangerSet.has(sq)) inner += `<rect class="danger-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (hint && hint.to === sq) inner += `<rect class="hint-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
            cells.push(`<g class="cell${target !== null ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}"><rect class="sq ${(r + c) % 2 ? 'dk' : 'lt'}" x="${x}" y="${y}" width="1" height="1"/>${mark}${inner}</g>`);
        }
    }
    // つながり：右・下・右下・左下の隣が同じ色なら、2つの駒の中心を結ぶ
    const linkLines = [];
    if (links && board) {
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const v = board[r * N + c];
                if (!v) continue;
                for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
                    const rr = r + dr;
                    const cc = c + dc;
                    if (rr > r1 || cc < c0 || cc > c1 || board[rr * N + cc] !== v) continue;
                    linkLines.push(`<line class="link l${v}" x1="${num(c - c0 + 0.5)}" y1="${num(r - r0 + 0.5)}" x2="${num(cc - c0 + 0.5)}" y2="${num(rr - r0 + 0.5)}"/>`);
                }
            }
        }
    }
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="loaboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMin meet"${size}><rect class="frame" x="${-pad}" y="${-pad}" width="${num(w + 2 * pad)}" height="${num(ph)}" rx=".1"/><g class="cells">${cells.join('')}</g><g class="links" pointer-events="none">${linkLines.join('')}</g></svg>`;
}
