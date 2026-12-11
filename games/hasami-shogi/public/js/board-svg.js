/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は 9×9 の木の盤。マス (行 r, 列 c) は x = c、y = r の1×1（viewBox の単位）。盤の一部だけ（rows・cols の範囲）も描ける
 * 駒は「歩」の駒。盤の下側にいる陣営の駒は上向き、上側の駒は下向き（将棋の駒と同じ）。後手の席から見るときは、盤を半回転して表示する（flip）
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
//   board：マスの駒（0 空き・1 先手・2 後手の配列。なければ全部空き）。flip：後手の席から見る向き（盤を半回転する。全体を描くときだけ）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   selected：選んだ駒のマス。targets：動かせる先（Map：マス → 取る駒の数）。movable：動かせる駒（Set）
//   last：{ from, to, captured }（直前の手。取られた駒のマスに ✕）。hint：{ from, to }（おすすめ）。anim：動かしたばかりの駒
//   put：いま動かした先などの金の輪（図用）。goal：次に動く先などの点線の輪（図用）。danger：危ない駒の赤い輪（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ board = null, flip = false, rows = [0, N - 1], cols = [0, N - 1], selected = -1, targets = null, movable = null, last = null, hint = null, anim = -1, put = [], goal = [], danger = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.12;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const full = r0 === 0 && r1 === N - 1 && c0 === 0 && c1 === N - 1;
    const turned = flip && full;
    const bottomSide = turned ? 2 : 1;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const dangerSet = new Set(danger);
    const takenSet = new Set(last?.captured ?? []);
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = turned ? (N - 1 - r) * N + (N - 1 - c) : r * N + c;
            const x = c - c0;
            const y = r - r0;
            const piece = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            const cx = x + 0.5;
            const cy = y + 0.5;
            let inner = '';
            let mark = '';
            if (last && (last.from === sq || last.to === sq)) mark += `<rect class="last-sq" x="${x}" y="${y}" width="1" height="1"/>`;
            if (takenSet.has(sq) && !piece) mark += `<path class="taken" d="M${num(x + 0.3)} ${num(y + 0.3)}L${num(x + 0.7)} ${num(y + 0.7)}M${num(x + 0.7)} ${num(y + 0.3)}L${num(x + 0.3)} ${num(y + 0.7)}"/>`;
            if (hint && hint.from === sq) mark += `<rect class="hint-from" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92"/>`;
            if (piece) {
                const size = 0.9;
                const up = piece === bottomSide;
                inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#d-p${piece}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"${up ? '' : ` transform="rotate(180 ${num(cx)} ${num(cy)})"`}/></g>`;
                if (movable?.has(sq)) inner += `<rect class="can-ring" x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".16"/>`;
            }
            if (selected === sq) inner += `<rect class="sel-ring" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92" rx=".14"/>`;
            if (target !== null) inner += target ? `<rect class="cap-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><circle class="dot cap" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>` : `<circle class="dot" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>`;
            if (putSet.has(sq)) inner += `<rect class="put-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (goalSet.has(sq)) inner += `<rect class="goal-ring" x="${x + 0.08}" y="${y + 0.08}" width=".84" height=".84" rx=".14"/>`;
            if (dangerSet.has(sq)) inner += `<rect class="danger-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (hint && hint.to === sq) inner += `<rect class="hint-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
            cells.push(`<g class="cell${target !== null ? ' open' : ''}${piece ? ' filled' : ''}" data-sq="${sq}"><rect class="sq" x="${x}" y="${y}" width="1" height="1"/>${mark}${inner}</g>`);
        }
    }
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="hsboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMin meet"${size}><rect class="frame" x="${-pad}" y="${-pad}" width="${num(w + 2 * pad)}" height="${num(ph)}" rx=".1"/><g class="cells">${cells.join('')}</g></svg>`;
}
