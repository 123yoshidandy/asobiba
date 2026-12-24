/**
 * 大盤を SVG で描く部品（ゲーム画面・タイトルの絵・遊び方の図で共通に使う）
 *
 * 座標は 1マス = 10、小盤 = 30、小盤の間のすき間 = 4（大盤の全体は 98×98。まわりに 1 の余白）
 * 小盤 b の左上は ((b%3)*34, floor(b/3)*34)、小盤の位置 c のマスの左上は、そこから ((c%3)*10, floor(c/3)*10)
 * 取られた小盤は、中の印をうすくして、大きな印をかぶせる。引き分けの小盤は灰色
 * 次に打てる小盤（targets）は、金の枠と明るい地で光らせる。ほかの決まっていない小盤は、少し暗くする
 *
 * options
 *   cells・owners：マスの印（81個）と、小盤の持ち主（9個）。なければ空
 *   open：押せるマス（Set）。ホバーで印の影が出る（turn の印）。targets：光らせる小盤（Set）
 *   last：最後に打ったマス。hint：おすすめのマス。anim：打ったばかりのマス（ぽんと出る）。winBoards：勝った3つの小盤（金の輪）
 *   put：いま打ったマス（金の輪）。goal：次に打つマスなどの印（点線の輪）
 *   width：画面の幅（px）。どちらもなければ親の大きさに合わせる。className：svg の class
 */

const CELL = 10;
const BOARD = 30;
const GAP = 4;
const STEP = BOARD + GAP;
const SPAN = 3 * BOARD + 2 * GAP;
const PAD = 1;

const num = (v) => Math.round(v * 1000) / 1000;
const MARK_ID = { 1: 'x', 2: 'o' };

export const boardOrigin = (b) => [(b % 3) * STEP, Math.floor(b / 3) * STEP];
export const cellOrigin = (sq) => {
    const b = Math.floor(sq / 9);
    const c = sq % 9;
    const [ox, oy] = boardOrigin(b);
    return [ox + (c % 3) * CELL, oy + Math.floor(c / 3) * CELL];
};

// 星（中心 cx,cy・外側の半径 R・内側の半径 r）の頂点
const starPoints = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const len = i % 2 ? r : R;
    return `${num(cx + len * Math.cos(angle))},${num(cy + len * Math.sin(angle))}`;
}).join(' ');

export function boardSvg({ cells = null, owners = null, open = null, targets = null, turn = 1, last = -1, hint = -1, anim = -1, winBoards = [], put = [], goal = [], width = null, className = '', label = '盤' } = {}) {
    const winSet = new Set(winBoards);
    const putSet = new Set(put);
    const goalSet = new Set(goal);
    const anyTarget = !!targets && targets.size > 0;
    const parts = [];
    for (let b = 0; b < 9; b++) {
        const [ox, oy] = boardOrigin(b);
        const owner = owners?.[b] ?? 0;
        // 取った小盤にも置ける決まりでは、取った小盤も光る
        const isTarget = !!targets?.has(b) && owner !== 3;
        const state = owner === 1 || owner === 2 ? `won-${MARK_ID[owner]}${isTarget ? ' target' : ''}` : owner === 3 ? 'drawn' : isTarget ? 'target' : anyTarget ? 'idle' : '';
        let inner = '';
        // 小盤の中の線（三目並べの井桁）
        inner += `<path class="grid" d="M${ox + 10} ${oy + 2.5}V${oy + 27.5}M${ox + 20} ${oy + 2.5}V${oy + 27.5}M${ox + 2.5} ${oy + 10}H${ox + 27.5}M${ox + 2.5} ${oy + 20}H${ox + 27.5}"/>`;
        for (let c = 0; c < 9; c++) {
            const sq = b * 9 + c;
            const [x, y] = cellOrigin(sq);
            const mark = cells?.[sq] ?? 0;
            const isOpen = !!open?.has(sq) && !mark;
            let cell = `<rect class="hit" x="${x}" y="${y}" width="${CELL}" height="${CELL}"/>`;
            if (isOpen) cell += `<use class="ghost" href="#d-${MARK_ID[turn]}" x="${x + 1.2}" y="${y + 1.2}" width="${CELL - 2.4}" height="${CELL - 2.4}"/>`;
            if (mark) {
                const size = CELL - 2;
                cell += `<g class="mark-g${anim === sq ? ' pop' : ''}" style="transform-origin:${x + 5}px ${y + 5}px"><use href="#d-${MARK_ID[mark]}" x="${x + 1}" y="${y + 1}" width="${size}" height="${size}"/></g>`;
            }
            if (last === sq) cell += `<circle class="last" cx="${x + 5}" cy="${y + 5}" r="4.3"/>`;
            if (putSet.has(sq)) cell += `<circle class="put-ring" cx="${x + 5}" cy="${y + 5}" r="4.4"/>`;
            if (goalSet.has(sq)) cell += `<circle class="goal-ring" cx="${x + 5}" cy="${y + 5}" r="4.2"/>`;
            if (hint === sq) cell += `<circle class="hint-ring" cx="${x + 5}" cy="${y + 5}" r="4.6"/><polygon class="hint-star" points="${starPoints(x + 5, y + 5, 3.3, 1.4)}"/>`;
            inner += `<g class="cell${isOpen ? ' open' : ''}${mark ? ' filled' : ''}" data-sq="${sq}">${cell}</g>`;
        }
        // 取られた小盤：大きな印をかぶせる
        if (owner === 1 || owner === 2) {
            inner += `<use class="big-mark" href="#d-${MARK_ID[owner]}" x="${ox + 1.5}" y="${oy + 1.5}" width="${BOARD - 3}" height="${BOARD - 3}"/>`;
        }
        const glow = isTarget ? `<rect class="sb-glow" x="${ox - 1}" y="${oy - 1}" width="${BOARD + 2}" height="${BOARD + 2}" rx="3.2"/>` : '';
        const win = winSet.has(b) ? `<rect class="win-ring" x="${ox - 1.2}" y="${oy - 1.2}" width="${BOARD + 2.4}" height="${BOARD + 2.4}" rx="3.4"/>` : '';
        parts.push(`<g class="sb ${state}" data-board="${b}">${glow}<rect class="sb-bg" x="${ox}" y="${oy}" width="${BOARD}" height="${BOARD}" rx="2.6"/>${inner}${win}</g>`);
    }
    const w = SPAN + 2 * PAD;
    const size = width ? ` style="width:${num(width)}px;height:${num(width)}px"` : '';
    return `<svg class="ttt-board${className ? ` ${className}` : ''}" viewBox="${-PAD} ${-PAD} ${w} ${w}" role="group" aria-label="${label}"${size}>${parts.join('')}</svg>`;
}
