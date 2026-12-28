/**
 * 盤の描き方と、押したときの動き
 * 玉には色の名前の字（白・灰・黒）を書く（色だけに頼らない）
 * 置く手は、玉の色 → 置く輪 → 抜く輪 の順。飛ぶ手は、玉 → 行き先
 */

import { CELLS, COLOR_NAMES, GOALS, NEIGHBORS, createState, cellName, stockOf } from './rules.js';

export const TITLE = 'ZÈRTZ';

const S = 100;
const FILL = ['#f7f3e8', '#9aa0a8', '#1b1b1f'];
const INK = ['#1b1b1f', '#1b1b1f', '#ffffff'];
export const xy = (i) => {
    const [q, r] = CELLS[i];
    return [(q + r / 2) * S, r * S * 0.866];
};

const marbleShape = (color, x, y, r = 32) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${FILL[color]}" stroke="#0b1f20" stroke-width="3"/><text x="${x}" y="${y}" class="mtext" fill="${INK[color]}" font-size="${r}">${COLOR_NAMES[color]}</text>`;
export const marbleIcon = (color) => `<svg class="stone" viewBox="-36 -36 72 72" aria-hidden="true">${marbleShape(color, 0, 0)}</svg>`;

// 置いている途中の手。pick = { color?, at?, from? }
export function onTap(view, pick, data) {
    const legal = view.legal;
    const jumping = legal[0]?.type === 'jump';
    const state = view.state;
    if (data.act === 'color') {
        const color = Number(data.color);
        if (jumping) return { pick, error: '飛べる玉があるので、先に取ります' };
        if (!stockOf(state)[color]) return { pick, error: 'その色の玉はありません' };
        return { pick: { color } };
    }
    const at = Number(data.pt);
    if (jumping) {
        const from = fromOf(view, pick);
        const move = legal.find(c => c.from === from && c.to === at);
        if (move) return { command: move };
        if (legal.some(c => c.from === at)) return { pick: { from: at } };
        return { pick, error: '光る玉を押して、行き先を選びます' };
    }
    const color = colorOf(view, pick);
    if (pick?.at !== undefined) {
        const move = legal.find(c => c.color === color && c.at === pick.at && c.remove === at);
        if (move) return { command: move };
        if (at === pick.at) return { pick: { color } };
    }
    const moves = legal.filter(c => c.color === color && c.at === at);
    if (!moves.length) return { pick, error: state.marbles[at] >= 0 ? 'そこには玉があります' : '点線のある輪を抜きます' };
    return moves[0].remove === -1 ? { command: moves[0] } : { pick: { color, at } };
}

export const colorOf = (view, pick) => pick?.color ?? [0, 1, 2].find(c => stockOf(view.state)[c] > 0) ?? 0;

function fromOf(view, pick) {
    if (pick?.from !== undefined) return pick.from;
    const froms = new Set(view.legal.map(c => c.from));
    return froms.size === 1 ? [...froms][0] : undefined;
}

export const hintPick = (view, command) => (command.type === 'jump' ? { from: command.from } : { color: command.color, at: command.at });

export function guideText(view, pick) {
    if (view.legal[0]?.type === 'jump') {
        if (view.state.chain >= 0) return '続けて飛びます。行き先を押してください';
        return fromOf(view, pick) === undefined ? '取れる玉があります。飛ぶ玉を押してください' : '行き先の輪を押してください';
    }
    if (pick?.at !== undefined) return '抜く輪（点線）を押してください';
    return `${COLOR_NAMES[colorOf(view, pick)]}の玉を置く輪を押してください`;
}

export function commandText(view, command) {
    if (command.type === 'jump') return `${cellName(command.from)}の玉で${cellName(command.to)}へ飛ぶ`;
    const removed = command.remove >= 0 ? `、${cellName(command.remove)}の輪を抜く` : '';
    return `${COLOR_NAMES[command.color]}を${cellName(command.at)}に置く${removed}`;
}

export function supplyHtml(view, pick, active) {
    const stock = stockOf(view.state);
    const own = !view.state.supply.some(n => n > 0);
    const chosen = active && view.legal[0]?.type === 'place' ? colorOf(view, pick) : -1;
    return `<span class="supply-label">${own ? '持ち玉' : '場の玉'}</span>${[0, 1, 2].map(c => `<button type="button" class="supply-btn${chosen === c ? ' chosen' : ''}" data-act="color" data-color="${c}" aria-pressed="${chosen === c}" aria-label="${COLOR_NAMES[c]} 残り${stock[c]}個">${marbleIcon(c)}<span>${stock[c]}</span></button>`).join('')}`;
}

export function stockText(view, seatColor) {
    const cap = view.state.cap[seatColor - 1];
    return cap.map((n, c) => `${COLOR_NAMES[c]}${n}/${GOALS[view.state.goal].need[c]}`).join(' ');
}

export function boardSvg({ view, active = false, pick = null, hint = null, fresh = false, plain = false }) {
    const { state, legal = [] } = view;
    const jumping = legal[0]?.type === 'jump';
    const from = active && jumping ? fromOf(view, pick) : undefined;
    const movable = new Set(active && jumping ? legal.map(c => c.from) : []);
    const targets = new Set(from === undefined ? [] : legal.filter(c => c.from === from).map(c => c.to));
    const color = active && !jumping ? colorOf(view, pick) : -1;
    const removable = new Set(active && pick?.at !== undefined ? legal.filter(c => c.color === color && c.at === pick.at).map(c => c.remove) : []);
    const last = plain ? null : view.lastMove;
    let under = '';
    let over = '';
    CELLS.forEach((_, i) => {
        const [x, y] = xy(i);
        if (!state.rings[i]) {
            const gone = fresh && last?.command.remove === i;
            if (gone) under += `<circle class="ring gone" cx="${x}" cy="${y}" r="38"/>`;
            return;
        }
        const marble = state.marbles[i];
        const cls = ['cell'];
        if (movable.has(i)) cls.push('movable');
        if (from === i) cls.push('selected');
        if (targets.has(i)) cls.push('target');
        if (removable.has(i)) cls.push('removable');
        if (last && (last.command.at === i || last.command.to === i)) cls.push('last');
        if (hint && (hint.type === 'jump' ? hint.from === i || hint.to === i : hint.at === i || hint.remove === i)) cls.push('recommended');
        const notes = [cellName(i), marble >= 0 ? `${COLOR_NAMES[marble]}の玉` : '空き', targets.has(i) ? '行き先' : '', removable.has(i) ? '抜けます' : '', movable.has(i) ? '飛べます' : ''].filter(Boolean).join('。');
        let body = `<circle class="hit" cx="${x}" cy="${y}" r="48"/><circle class="ring" cx="${x}" cy="${y}" r="38"/><circle class="mark" cx="${x}" cy="${y}" r="46"/>`;
        if (marble >= 0) {
            let move = '';
            if (fresh && last?.command.type === 'jump' && last.command.to === i) {
                const [fx, fy] = xy(last.command.from);
                move = ` class="hop" style="--dx:${fx - x}px;--dy:${fy - y}px"`;
            }
            body += `<g${move}>${marbleShape(marble, x, y)}</g>`;
        } else if (targets.has(i)) body += `<circle class="dot" cx="${x}" cy="${y}" r="13"/>`;
        if (active && pick?.at === i) body += `<g opacity=".65">${marbleShape(color, x, y)}</g>`;
        const attr = active ? ` data-act="cell" data-pt="${i}" role="button" aria-label="${notes}"` : '';
        over += `<g class="${cls.join(' ')}"${attr}>${body}</g>`;
    });
    return `<svg class="grid" viewBox="-355 -315 710 630" role="group" aria-label="盤">${under}${over}</svg>`;
}

export const render = ({ board, ...options }) => {
    board.innerHTML = boardSvg(options);
};

export function titleArt() {
    const state = createState();
    for (const i of [0, 3, 33, 36, 21]) state.rings[i] = 0;
    [[9, 0], [10, 1], [18, 2], [19, 0], [26, 1]].forEach(([i, c]) => { state.marbles[i] = c; });
    return boardSvg({ view: { state, legal: [] }, plain: true });
}

export function helpHtml() {
    const picture = (marbles, gone, caption) => {
        // 一列の小さい図
        const items = marbles.map((m, i) => (gone === i
            ? `<circle cx="${i * 100}" cy="0" r="38" fill="none" stroke="#d9a86a" stroke-width="6" stroke-dasharray="10 12"/>`
            : `<circle cx="${i * 100}" cy="0" r="38" fill="none" stroke="#d9a86a" stroke-width="12"/>${m >= 0 ? marbleShape(m, i * 100, 0) : ''}`)).join('');
        return `<figure class="pic"><svg viewBox="-50 -50 ${marbles.length * 100} 100" aria-hidden="true">${items}</svg><figcaption>${caption}</figcaption></figure>`;
    };
    return `<h3 data-tab="目的">目的</h3>
        <p>取った玉を先に <b>白4個・灰5個・黒6個</b> のどれか、または <b>3色を3個ずつ</b> 集めたら勝ちです。「短い」では、白3・灰4・黒5、または3色を2個ずつです。</p>
        <h3 data-tab="置く">置く</h3>
        <p>玉の色は、どちらの人もどれでも使えます。好きな色を空いた輪に置き、そのあと端の空いた輪を1つ抜きます（となり合う2方向に輪がないもの）。盤はだんだん狭くなります。</p>
        ${picture([0, -1, -1], 2, '白を置いて、右の端の輪を抜く')}
        <h3 data-tab="取る">取る</h3>
        <p>となりの玉は、向こうが空いていれば飛びこえて取れます。取れるときは<b>必ず取り</b>、続けて飛べるときは続けて飛びます。取るのをねらわせる置き方が大事です。</p>
        ${picture([2, 1, -1], -1, '黒が灰を飛びこえて、灰を取る')}
        <h3 data-tab="分かれる">分かれた盤</h3>
        <p>輪を抜いて盤が分かれ、片方の輪がすべて玉で埋まったら、その玉は手番の人がまとめてもらえます。</p>
        <p>場の玉がなくなったら、自分が取った玉を置きます。置ける所も取れる玉もなくなったとき、または300手番になったときは引き分けです。</p>`;
}
