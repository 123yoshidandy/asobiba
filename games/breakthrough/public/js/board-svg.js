/**
 * 盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 盤は n×n の市松模様。マス (行 r, 列 c) は x = c、y = r の1×1（viewBox の単位）
 * flip：自分の駒が下に来るように、盤を 180° 回して描く（紫を選んだとき）。マスの番号は変わらない
 * 盤の一部だけ（rows・cols の範囲）も描ける。盤の端にあたる辺には、橙（r=0 の辺）・紫（r=n-1 の辺）の細い帯を引く：その色の駒が目指す辺
 */

const num = (v) => Math.round(v * 1000) / 1000;

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

// options
//   n：盤の大きさ。board：マスの駒（0 空き・1 橙・2 紫の配列。なければ全部空き）
//   rows・cols：描く範囲（両端を含む）。既定は盤全体
//   flip：180° 回す
//   selected：選んだ駒のマス。targets：動かせる先（Map：マス → 取るなら true）。movable：動かせる駒（Set）
//   last：{ from, to }（直前の手）。hint：{ from, to }（おすすめ）。win：最奥に届いた駒のマス。anim：動かしたばかりの駒
//   put：いま動かした先などの金の輪（図用）。goal：次に動く先などの点線の輪（図用）
//   width：画面の幅（px）。scale：1マスあたりの px。どちらもなければ親の大きさに合わせる。className：svg の class
export function boardSvg({ n = 8, board = null, rows = [0, n - 1], cols = [0, n - 1], flip = false, selected = -1, targets = null, movable = null, last = null, hint = null, win = -1, anim = -1, put = [], goal = [], width = null, scale = 0, className = '', label = '盤' } = {}) {
    const pad = 0.2;
    const [r0, r1] = rows;
    const [c0, c1] = cols;
    // 論理のマス (r, c) の画面の位置（左上）
    const place = (r, c) => (flip ? [c1 - c, r1 - r] : [c - c0, r - r0]);
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const cells = [];
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const sq = r * n + c;
            const [x, y] = place(r, c);
            const color = board?.[sq] ?? 0;
            const target = targets?.has(sq) ? targets.get(sq) : null;
            const cx = x + 0.5;
            const cy = y + 0.5;
            // 画面で上へ進む駒（橙は flip でなければ上、紫は flip のとき上）の山形は上向き
            const up = (color === 1) !== flip;
            let inner = '';
            let mark = '';
            if (last && (last.from === sq || last.to === sq)) mark += `<rect class="last-sq" x="${x}" y="${y}" width="1" height="1"/>`;
            if (hint && hint.from === sq) mark += `<rect class="hint-from" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92"/>`;
            if (color) {
                const size = 0.86;
                const chev = color === 1 ? 'chev1' : 'chev2';
                const turn = up ? '' : ` transform="rotate(180 ${num(cx)} ${num(cy)})"`;
                inner += `<g class="piece-g${anim === sq ? ' pop' : ''}" style="transform-origin:${num(cx)}px ${num(cy)}px"><use href="#d-${color === 1 ? 'orange' : 'violet'}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"/><use href="#d-${chev}" x="${num(cx - size / 2)}" y="${num(cy - size / 2)}" width="${size}" height="${size}"${turn}/></g>`;
                if (movable?.has(sq)) inner += `<rect class="can-ring" x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".16"/>`;
            }
            if (selected === sq) inner += `<rect class="sel-ring" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92" rx=".14"/>`;
            if (target !== null) inner += target ? `<rect class="cap-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>` : `<circle class="dot" cx="${num(cx)}" cy="${num(cy)}" r=".17"/>`;
            if (win === sq) inner += `<rect class="win-ring" x="${x + 0.03}" y="${y + 0.03}" width=".94" height=".94" rx=".16"/>`;
            if (putSet.has(sq)) inner += `<rect class="put-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;
            if (goalSet.has(sq)) inner += `<rect class="goal-ring" x="${x + 0.08}" y="${y + 0.08}" width=".84" height=".84" rx=".14"/>`;
            if (hint && hint.to === sq) inner += `<rect class="hint-ring" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/><polygon class="hint-star" points="${starPoints(cx, cy, 0.3, 0.13)}"/>`;
            cells.push(`<g class="cell${target !== null ? ' open' : ''}${color ? ' filled' : ''}" data-sq="${sq}"><rect class="sq ${(r + c) % 2 ? 'dark' : 'light'}" x="${x}" y="${y}" width="1" height="1"/>${mark}${inner}</g>`);
        }
    }
    // 目指す辺の帯：橙は r=0 の辺、紫は r=n-1 の辺（flip なら上下が逆）
    const edges = [];
    if (r0 === 0) edges.push(`<rect class="edge edge-orange" x="0" y="${flip ? h + 0.03 : -0.16}" width="${w}" height=".13"/>`);
    if (r1 === n - 1) edges.push(`<rect class="edge edge-violet" x="0" y="${flip ? -0.16 : h + 0.03}" width="${w}" height=".13"/>`);
    const px = width || (scale ? w * scale : 0);
    const ph = h + 2 * pad;
    const size = px ? ` style="width:${num(px)}px;height:${num(px * ph / (w + 2 * pad))}px"` : '';
    return `<svg class="bkboard${className ? ` ${className}` : ''}" viewBox="${-pad} ${-pad} ${num(w + 2 * pad)} ${num(ph)}" role="group" aria-label="${label}"${size}><g class="cells">${cells.join('')}</g>${edges.join('')}</svg>`;
}
