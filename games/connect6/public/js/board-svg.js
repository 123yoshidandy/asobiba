/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は n×n（15 か 19）の、木目の色の盤。碁盤のように、線の交点に石を置く。マス（行 r・列 c）は x = c、y = r の 1×1（viewBox の単位）で、交点はその中心
 * 盤の一部だけ（rows・cols の範囲）も描ける。範囲が盤の端でなければ、線は範囲の外へ続くように描く
 * 石は、黒（玄武岩）と白（さんご）の丸い石。丸いので、盤を回さずにどちらの席からも同じ向きで見る
 */

const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// 盤の目印の点（星）の位置（行・列とも）
const STAR = { 15: [3, 7, 11], 19: [3, 9, 15] };

// options
//   n：盤の一辺（既定 15）。board：マスの石（0 空き・1 黒・2 白の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   hits：押せる範囲として、空きマスごとに当たりの領域を付ける（画面の盤だけ）
//   pending：置きかけの石 [{ sq, side }]（半透明）。last：直前の手の石（金の輪）。win：勝ちを作った並び（金の太い輪）。hint：おすすめ（金の枠と★。空きマス）
//   mark：置く場所の点線の輪（図用）。danger：危ない場所の赤い輪（図用）。numbers：石に重ねる番号（Map：マス → 文字。図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ n = 15, board = null, rows = [0, n - 1], cols = [0, n - 1], hits = false, pending = [], last = [], win = [], hint = [], mark = [], danger = [], numbers = null, width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.14;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const pendingSide = new Map(pending.map(p => [p.sq, p.side]));
    const lastSet = new Set(last);
    const winSet = new Set(win);
    const hintSet = new Set(hint);
    const markSet = new Set(mark);
    const dangerSet = new Set(danger);
    // 線：範囲が盤の端なら、端の交点で止める。そうでなければ範囲の外へ続ける
    const lines = [];
    const xa = c0 === 0 ? 0.5 : 0;
    const xb = c1 === n - 1 ? w - 0.5 : w;
    const ya = r0 === 0 ? 0.5 : 0;
    const yb = r1 === n - 1 ? h - 0.5 : h;
    for (let r = r0; r <= r1; r++) {
        const y = r - r0 + 0.5;
        lines.push(`<path class="line${r === 0 || r === n - 1 ? ' edge' : ''}" d="M${xa} ${y}H${num(xb)}"/>`);
    }
    for (let c = c0; c <= c1; c++) {
        const x = c - c0 + 0.5;
        lines.push(`<path class="line${c === 0 || c === n - 1 ? ' edge' : ''}" d="M${x} ${ya}V${num(yb)}"/>`);
    }
    const stars = [];
    for (const r of STAR[n] ?? []) {
        for (const c of STAR[n]) {
            if (r >= r0 && r <= r1 && c >= c0 && c <= c1) stars.push(`<circle class="star" cx="${c - c0 + 0.5}" cy="${r - r0 + 0.5}" r=".09"/>`);
        }
    }
    const marks = [];
    const stones = [];
    const rects = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * n + c;
            const cx = c - c0 + 0.5;
            const cy = r - r0 + 0.5;
            const piece = board?.[sq] ?? 0;
            if (piece) {
                const size = 0.92;
                stones.push(`<use class="stone" href="#d-p${piece}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/>`);
                if (numbers?.has(sq)) marks.push(`<text class="num n${piece}" x="${num(cx)}" y="${num(cy + 0.13)}">${numbers.get(sq)}</text>`);
            } else {
                if (pendingSide.has(sq)) {
                    const size = 0.92;
                    stones.push(`<use class="stone pending-stone" href="#d-p${pendingSide.get(sq)}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/>`);
                }
                if (hits) rects.push(`<rect class="hit" data-sq="${sq}" x="${c - c0}" y="${r - r0}" width="1" height="1"/>`);
            }
            if (lastSet.has(sq)) marks.push(`<circle class="last-ring" cx="${num(cx)}" cy="${num(cy)}" r=".5"/>`);
            if (winSet.has(sq)) marks.push(`<circle class="win-ring" cx="${num(cx)}" cy="${num(cy)}" r=".52"/>`);
            if (markSet.has(sq)) marks.push(`<circle class="mark-ring" cx="${num(cx)}" cy="${num(cy)}" r=".42"/>`);
            if (dangerSet.has(sq)) marks.push(`<circle class="danger-ring" cx="${num(cx)}" cy="${num(cy)}" r=".46"/>`);
            if (hintSet.has(sq)) marks.push(`<circle class="hint-ring" cx="${num(cx)}" cy="${num(cy)}" r=".46"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`);
        }
    }
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="c6board${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}" preserveAspectRatio="xMidYMin meet"${size}><rect class="frame" x="${-pad}" y="${-pad}" width="${num(w + 2 * pad)}" height="${num(ph)}" rx=".14"/><g class="lines">${lines.join('')}${stars.join('')}</g><g class="stones">${stones.join('')}</g><g class="marks">${marks.join('')}</g><g class="hits">${rects.join('')}</g></svg>`;
}
