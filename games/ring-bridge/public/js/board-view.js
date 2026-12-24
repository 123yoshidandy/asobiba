/**
 * 盤の描き方と、押したときの動き
 * 石は色のほかに印で見分ける（黒は中に丸、白は中に四角）。角のマスはひし形の印、辺のマスは色の違いで分かる
 * 手は、マスを押して予定地を出し、同じマスか「ここに置く」を押して決める
 */

import { geometry, createState, cellName, COLOR_NAMES, bits } from './rules.js';

export const TITLE = '輪と橋';

const R = 50;
const H = Math.sqrt(3) * R;

const center = (geo, i) => {
    const [q, r] = geo.coords[i];
    return [1.5 * R * q, H * (r + q / 2)];
};
const hexPoints = (x, y, r = R - 2) => [0, 1, 2, 3, 4, 5].map(k => `${(x + r * Math.cos(Math.PI / 3 * k)).toFixed(1)},${(y + r * Math.sin(Math.PI / 3 * k)).toFixed(1)}`).join(' ');

const stoneShape = (color, x, y, r = 30) => {
    const [fill, ink] = color === 1 ? ['#171b26', '#f5f1e6'] : ['#f7f3e8', '#171b26'];
    const mark = color === 1 ? `<circle cx="${x}" cy="${y}" r="${r * 0.3}" fill="${ink}"/>` : `<rect x="${x - r * 0.28}" y="${y - r * 0.28}" width="${r * 0.56}" height="${r * 0.56}" fill="${ink}"/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${color === 1 ? '#8b93ab' : '#171b26'}" stroke-width="3"/>${mark}`;
};

// pick = { at }
export function onTap(view, pick, data) {
    if (data.act === 'swap') return { command: { type: 'swap' } };
    if (data.act === 'confirm') return pick?.at === undefined ? null : { command: { type: 'place', at: pick.at } };
    const at = Number(data.pt);
    if (view.state.cells[at]) return { pick, error: 'そのマスには石があります' };
    return pick?.at === at ? { command: { type: 'place', at } } : { pick: { at } };
}

export const hintPick = (view, command) => (command.type === 'place' ? { at: command.at } : null);

export function guideText(view, pick) {
    if (pick?.at !== undefined) return `${cellName(view.state.size, pick.at)}：もう一度押すと置きます`;
    if (view.legal.some(c => c.type === 'swap')) return '置くか、色を交換できます';
    return '置くマスを押してください';
}

export function commandText(view, command) {
    return command.type === 'swap' ? '色を交換する' : `${cellName(view.state.size, command.at)}に置く`;
}

export function supplyHtml(view, pick, active, hint = null) {
    if (view.over || !active) return `<span class="legend">輪・橋（角2つ）・三又（辺3つ）のどれかで勝ち</span>`;
    const swap = view.legal.some(c => c.type === 'swap')
        ? `<button type="button" class="btn secondary act${hint?.type === 'swap' ? ' recommended' : ''}" data-act="swap">色を交換</button>` : '';
    return `${swap}<button type="button" class="btn primary act" data-act="confirm"${pick?.at === undefined ? ' disabled' : ''}>ここに置く</button>`;
}

export function stockText(view, seatColor) {
    const count = view.state.cells.filter(c => c === seatColor).length;
    return `${COLOR_NAMES[seatColor]} ${count}個`;
}

export function boardSvg({ view, active = false, pick = null, hint = null, fresh = false, plain = false }) {
    const { state } = view;
    const geo = geometry(state.size);
    const n = state.size - 1;
    const win = new Set(state.win ?? []);
    const last = plain ? null : view.lastMove?.command?.at;
    let cellsSvg = '';
    let lines = '';
    for (let i = 0; i < geo.count; i++) {
        const [x, y] = center(geo, i);
        const color = state.cells[i];
        const cls = ['cell'];
        if (geo.corner[i]) cls.push('corner');
        else if (geo.edge[i]) cls.push(bits(geo.edge[i] - 1) % 2 ? 'edge-a' : 'edge-b');
        if (last === i) cls.push('last');
        if (pick?.at === i) cls.push('selected');
        if (hint?.type === 'place' && hint.at === i) cls.push('recommended');
        if (win.has(i)) cls.push('win');
        let inner = `<polygon class="hex" points="${hexPoints(x, y)}"/>`;
        if (color) inner += `<g${fresh && last === i ? ' class="born"' : ''}>${stoneShape(color, x, y)}</g>`;
        else if (geo.corner[i]) inner += `<path class="corner-mark" d="M${x} ${y - 11}l11 11-11 11-11-11z"/>`;
        if (pick?.at === i && active) inner += `<g class="ghost">${stoneShape(state.turn, x, y)}</g>`;
        if (win.has(i)) inner += `<circle class="win-mark" cx="${x}" cy="${y}" r="35"/>`;
        const notes = [cellName(state.size, i), color ? `${COLOR_NAMES[color]}の石` : '空き', geo.corner[i] ? '角' : geo.edge[i] ? '辺' : ''].filter(Boolean).join('。');
        const attr = active ? ` data-act="cell" data-pt="${i}" role="button" aria-label="${notes}"` : '';
        cellsSvg += `<g class="${cls.join(' ')}"${attr}>${inner}</g>`;
    }
    for (const i of win) {
        const [x, y] = center(geo, i);
        for (const j of geo.near[i]) {
            if (j <= i || !win.has(j)) continue;
            const [x2, y2] = center(geo, j);
            lines += `<line class="win-line" x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"/>`;
        }
    }
    const w = (3 * n + 2) * R;
    const h = (2 * n + 1) * H;
    return `<svg class="grid" viewBox="${-w / 2 - 3} ${-h / 2 - 3} ${w + 6} ${h + 6}" role="group" aria-label="盤">${cellsSvg}${lines}</svg>`;
}

// 盤の縦横の比（CSS で、幅と高さの両方に収める）
export const ratioOf = (size) => (3 * (size - 1) + 2) / ((2 * size - 1) * Math.sqrt(3));

export const render = ({ board, ...options }) => {
    board.style.setProperty('--ratio', ratioOf(options.view.state.size).toFixed(3));
    board.innerHTML = boardSvg(options);
};

export function titleArt() {
    const state = createState('5');
    const geo = geometry(5);
    const at = (q, r) => geo.coords.findIndex(c => c[0] === q && c[1] === r);
    const ring = [at(1, 0), at(1, -1), at(0, -1), at(-1, 0), at(-1, 1), at(0, 1)];
    ring.forEach(i => { state.cells[i] = 1; });
    [at(0, 0), at(2, 0), at(-2, 1), at(1, 1), at(-1, -1)].forEach(i => { state.cells[i] = 2; });
    state.win = ring;
    return boardSvg({ view: { state, legal: [] }, plain: true });
}

// 遊び方の図：一辺5の盤に、勝ちの形を1つ
function picture(coords, caption) {
    const state = createState('5');
    const geo = geometry(5);
    state.win = coords.map(([q, r]) => geo.coords.findIndex(c => c[0] === q && c[1] === r));
    state.win.forEach(i => { state.cells[i] = 1; });
    return `<figure class="pic">${boardSvg({ view: { state, legal: [] }, plain: true })}<figcaption>${caption}</figcaption></figure>`;
}

export function helpHtml() {
    return `<h3 data-tab="目的">目的</h3>
        <p>六角の盤に1つずつ石を置き、<b>輪・橋・三又</b>のどれかを先に作ると勝ちです。</p>
        <h3 data-tab="輪">輪</h3>
        <p>自分の石の輪で、1マス以上を囲みます。中は空きでも、どちらの石でもかまいません。</p>
        ${picture([[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]], '6個で作る、いちばん小さな輪')}
        <h3 data-tab="橋">橋</h3>
        <p>盤の<b>角を2つ</b>、自分の石でつなぎます。角はひし形の印のある6マスです。</p>
        ${picture([[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], '向かい合う角をつないだ橋')}
        <h3 data-tab="三又">三又</h3>
        <p>盤の<b>辺を3つ</b>、自分の石でつなぎます。角のマスは、辺に数えません。</p>
        ${picture([[0, 0], [1, 0], [2, 0], [3, 0], [4, -1], [4, -2], [0, -1], [0, -2], [0, -3], [1, -4], [-1, 1], [-2, 2], [-3, 3], [-3, 4]], '3つの辺に伸ばした三又')}
        <h3 data-tab="交換">交換</h3>
        <p>交換の決まりを「あり」にすると、後手は最初の1回だけ、置くかわりに<b>色を交換</b>できます（先手の置いた石が自分の石になります）。先手の有利を減らすための決まりです。</p>`;
}
