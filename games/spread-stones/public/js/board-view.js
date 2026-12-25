/**
 * 盤の描き方と、押したときの動き
 * 石は色のほかに印で見分ける（白は中に丸、橙は中に四角）。行き先は、増える所が塗りの点、跳ぶ所が輪
 * 手は、自分の石 → 行き先 の順に押す
 */

import { SIZE, COUNT, COLOR_NAMES, createState, cellName, colOf, rowOf, distance, countOf } from './rules.js';

export const TITLE = '染めひろげ';

const S = 100;
const xy = (i) => [colOf(i) * S + S / 2, rowOf(i) * S + S / 2];

const stoneShape = (color, x, y, r = 36) => {
    const [fill, ink] = color === 1 ? ['#f7f3e8', '#2b2350'] : ['#f2a33c', '#2b2350'];
    const mark = color === 1 ? `<circle cx="${x}" cy="${y}" r="${r * 0.34}" fill="${ink}"/>` : `<rect x="${x - r * 0.32}" y="${y - r * 0.32}" width="${r * 0.64}" height="${r * 0.64}" fill="${ink}"/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="#17122e" stroke-width="4"/>${mark}`;
};
export const stoneIcon = (color) => `<svg class="stone" viewBox="-40 -40 80 80" aria-hidden="true">${stoneShape(color, 0, 0)}</svg>`;

// pick = { from }
export function onTap(view, pick, data) {
    const at = Number(data.pt);
    const { cells, turn } = view.state;
    if (cells[at] === turn) {
        if (pick?.from === at) return { pick: null };
        return view.legal.some(c => c.from === at) ? { pick: { from: at } } : { pick, error: 'その石は動けません' };
    }
    if (pick?.from === undefined) return { pick: null, error: '先に、自分の石を押します' };
    const move = view.legal.find(c => c.from === pick.from && c.to === at);
    return move ? { command: move } : { pick, error: '点か輪のあるマスへ動けます' };
}

export const hintPick = (view, command) => ({ from: command.from });

export const guideText = (view, pick) => (pick?.from === undefined ? '動かす石を押してください' : '点なら増える、輪なら跳びます');

export function commandText(view, { from, to }) {
    return `${cellName(from)}の石を${cellName(to)}へ${distance(from, to) === 1 ? '増やす' : '跳ばす'}`;
}

export const supplyHtml = () => `<span><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6" fill="currentColor"/></svg>隣：増える</span><span><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="3"/></svg>2マス先：跳ぶ</span>`;

export function stockText(view, seatColor) {
    return `${COLOR_NAMES[seatColor]} ${countOf(view.state.cells, seatColor)}個`;
}

export function boardSvg({ view, active = false, pick = null, hint = null, fresh = false, plain = false }) {
    const { state } = view;
    const from = active ? pick?.from : undefined;
    const targets = new Set(from === undefined ? [] : view.legal.filter(c => c.from === from).map(c => c.to));
    const last = plain ? null : view.lastMove;
    const taken = new Set(fresh && last ? last.taken : []);
    let body = '';
    for (let i = 0; i < COUNT; i++) {
        const [x, y] = xy(i);
        const color = state.cells[i];
        if (color < 0) {
            body += `<rect class="hole" x="${x - 42}" y="${y - 42}" width="84" height="84" rx="14"/>`;
            continue;
        }
        const cls = ['cell'];
        if (from === i) cls.push('selected');
        if (last && (last.command.from === i || last.command.to === i)) cls.push('last');
        if (hint && (hint.from === i || hint.to === i)) cls.push('recommended');
        let inner = `<rect class="square" x="${x - 48}" y="${y - 48}" width="96" height="96" rx="12"/>`;
        if (color > 0) {
            let attr = '';
            if (fresh && last?.command.to === i) {
                if (distance(last.command.from, i) === 1) attr = ' class="born"';
                else {
                    const [fx, fy] = xy(last.command.from);
                    attr = ` class="hop" style="--dx:${fx - x}px;--dy:${fy - y}px"`;
                }
            } else if (taken.has(i)) attr = ' class="dyed"';
            inner += `<g${attr}>${stoneShape(color, x, y)}</g>`;
        }
        const near = targets.has(i) && distance(from, i) === 1;
        if (targets.has(i)) inner += near ? `<circle class="near" cx="${x}" cy="${y}" r="14"/>` : `<circle class="far" cx="${x}" cy="${y}" r="18"/>`;
        const notes = [cellName(i), color > 0 ? `${COLOR_NAMES[color]}の石` : '空き', targets.has(i) ? (near ? '増えられます' : '跳べます') : ''].filter(Boolean).join('。');
        const attr = active ? ` data-act="cell" data-pt="${i}" role="button" aria-label="${notes}"` : '';
        body += `<g class="${cls.join(' ')}"${attr}>${inner}</g>`;
    }
    return `<svg class="grid" viewBox="-4 -4 ${SIZE * S + 8} ${SIZE * S + 8}" role="group" aria-label="盤">${body}</svg>`;
}

export const render = ({ board, ...options }) => {
    board.innerHTML = boardSvg(options);
};

export function titleArt() {
    const state = createState();
    Object.assign(state.cells, { 8: 1, 9: 1, 16: 1, 17: 2, 24: 2, 25: 1, 31: 2, 32: 2, 40: 2 });
    return boardSvg({ view: { state, legal: [] }, plain: true });
}

// 遊び方の図：5×3 の小さな盤
function picture(rows, marks, caption) {
    let body = '';
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
        const x = c * S + 50, y = r * S + 50;
        body += `<rect class="square" x="${x - 48}" y="${y - 48}" width="96" height="96" rx="12"/>`;
        if (ch === '1' || ch === '2') body += stoneShape(Number(ch), x, y);
        if (ch === 'n') body += `<circle class="near" cx="${x}" cy="${y}" r="14"/>`;
        if (ch === 'f') body += `<circle class="far" cx="${x}" cy="${y}" r="18"/>`;
    }));
    return `<figure class="pic"><svg viewBox="-4 -4 ${rows[0].length * S + 8} ${rows.length * S + 8}" aria-hidden="true">${body}${marks}</svg><figcaption>${caption}</figcaption></figure>`;
}

export function helpHtml() {
    return `<h3 data-tab="目的">目的</h3>
        <p>盤が埋まるか、どちらかの石がなくなったときに、<b>石の多いほうの勝ち</b>です。終わったあとは、‹ › で1手ずつ見返せます。</p>
        <h3 data-tab="動かす">動かす</h3>
        <p>自分の石を1つ選びます。<b>隣の空きマス</b>（斜めも）へは、元の石を残して<b>増えます</b>。<b>2マス先</b>へは<b>跳びます</b>（元のマスは空きます）。</p>
        ${picture(['fffff', 'fnnnf', 'fn1nf'], '', '点は増える所、輪は跳ぶ所')}
        <h3 data-tab="染める">染める</h3>
        <p>着いた先のまわり8マスにある相手の石は、ぜんぶ自分の色になります。</p>
        ${picture(['02200', '10n00', '00200'], '', '点に着くと、まわりの3個が白になる')}
        <p>動けないときは、自動で相手の番が続きます。どちらも動けないときと200手になったときも、終わりにして石を数えます。同じ数なら引き分けです。</p>`;
}
