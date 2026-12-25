/**
 * かさね三目の盤の描き方と、押したときの動き
 * 赤の駒には●、青の駒には▲の印を付ける（色だけに頼らない）。大きさは円の大きさと字で表す
 */

import { colorOfPiece, sizeOf, sizeName, ptName, handSizes, handCount, topOf, winningLine, createState, applyTo, COLOR_NAME } from './rules.js';

export const TITLE = 'かさね三目';
export const STEP_NAMES = { play: '手番' };

const MARK = {
    1: '<circle cx="50" cy="38" r="11" fill="#fff"/>',
    2: '<path d="M50 25L63 48H37Z" fill="#fff"/>'
};
const FILL = { 1: '#d84a3a', 2: '#2f72c9' };

export const pieceIcon = (color, label = '') => `<svg class="stone c${color}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="52" r="46" fill="rgba(0,0,0,.35)"/><circle cx="50" cy="48" r="46" fill="${FILL[color]}" stroke="#fff" stroke-opacity=".7" stroke-width="3"/>${MARK[color]}<text x="50" y="80" text-anchor="middle" font-size="27" font-weight="800" fill="#fff">${label}</text></svg>`;

const scale = (n, size) => (n === 4 ? [44, 60, 76, 92] : [52, 72, 92])[size - 1];
const pieceName = (n, code) => `${COLOR_NAME[colorOfPiece(code)]}の${sizeName(n, sizeOf(code))}`;

export const stockText = (view, color) => `手持ち ${handCount(view.state, color)}`;

// 盤（n×n のマス）の HTML。act があれば押せる
function cellsHtml(state, { marks = {}, act = false, lastPt = null, winPts = [], fresh = false } = {}) {
    const { n } = state;
    return state.cells.map((stack, pt) => {
        const top = stack[stack.length - 1];
        const under = stack.slice(0, -1);
        const classes = ['cell', marks[pt] ?? '', winPts.includes(pt) ? 'win' : '', pt === lastPt ? 'last' : ''].join(' ');
        const piece = top ? `<span class="piece${fresh && pt === lastPt ? ' anim' : ''}" style="width:${scale(n, sizeOf(top))}%;height:${scale(n, sizeOf(top))}%">${pieceIcon(colorOfPiece(top), sizeName(n, sizeOf(top)))}</span>` : '';
        const below = under.length ? `<span class="under" aria-hidden="true">${under.map(c => `<i class="c${colorOfPiece(c)}">${sizeName(n, sizeOf(c))}</i>`).join('')}</span>` : '';
        const label = `${ptName(n, pt)}（${top ? pieceName(n, top) : '空き'}${under.length ? `。下に${under.map(c => pieceName(n, c)).join('、')}` : ''}）`;
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const body = `${piece}${below}${star}`;
        return act
            ? `<button type="button" class="${classes}" data-act="cell" data-pt="${pt}" aria-label="${label}">${body}</button>`
            : `<span class="${classes}">${body}</span>`;
    }).join('');
}

const targetsOf = (view, pick) => view.legal.filter(c => (pick?.size !== undefined ? c.type === 'place' && c.size === pick.size : pick?.from !== undefined && c.type === 'move' && c.from === pick.from));

export function render({ board, tray, view, active, pick, hint, fresh }) {
    const { state } = view;
    const { n } = state;
    const marks = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        if (pick) targetsOf(view, pick).forEach(c => add(c.pt ?? c.to, 'target'));
        else view.legal.forEach(c => { if (c.type === 'move') add(c.from, 'movable'); });
        if (pick?.from !== undefined) add(pick.from, 'selected');
    }
    if (hint) {
        add(hint.pt ?? hint.to, 'recommended');
        if (hint.from !== undefined) add(hint.from, 'recommended');
    }
    const last = view.lastMove?.command;
    const winner = view.over && view.winner !== null ? winningLine(state, view.winner === view.firstSeat ? 1 : 2) : null;
    board.style.setProperty('--n', n);
    board.innerHTML = cellsHtml(state, { marks, act: true, lastPt: last ? last.pt ?? last.to : null, winPts: winner ?? [], fresh });

    const color = view.current === view.firstSeat ? 1 : 2;
    const sizes = handSizes(state, color);
    const all = n === 4 ? [1, 2, 3, 4] : [1, 2, 3];
    tray.innerHTML = all.map(size => {
        const count = n === 3 ? state.hand[color - 1][size - 1] : state.hand[color - 1].filter(h => h === size).length;
        const can = active && sizes.includes(size) && view.legal.some(c => c.type === 'place' && c.size === size);
        const classes = ['hand', pick?.size === size ? 'selected' : '', hint?.type === 'place' && hint.size === size ? 'recommended' : ''].join(' ');
        return `<button type="button" class="${classes}" data-act="hand" data-size="${size}" ${can ? '' : 'disabled'} aria-pressed="${pick?.size === size}" aria-label="手持ちの${COLOR_NAME[color]}の${sizeName(n, size)}（${count}個）">
            <span class="ic" style="width:${scale(n, size) * 0.42}px;height:${scale(n, size) * 0.42}px">${pieceIcon(color)}</span><span class="num">${sizeName(n, size)}×${count}</span></button>`;
    }).join('');
}

export function guideText(view, pick) {
    if (pick) return '光るマスを押してください';
    return view.legal.some(c => c.type === 'move') ? '手持ちか、盤の自分の駒を選んでください' : '手持ちの駒を選んでください';
}

export function onTap(view, pick, data) {
    if (data.act === 'hand') {
        const size = Number(data.size);
        return { pick: pick?.size === size ? null : { size } };
    }
    const pt = Number(data.pt);
    const found = targetsOf(view, pick).find(c => (c.pt ?? c.to) === pt);
    if (found) return { command: found };
    if (view.legal.some(c => c.type === 'move' && c.from === pt)) return { pick: pick?.from === pt ? null : { from: pt } };
    return { error: pick ? 'そこには置けません' : '先に駒を選んでください', pick: null };
}

export const hintPick = (view, command) => (command.type === 'place' ? { size: command.size } : { from: command.from });

export function commandText(view, command) {
    const { state } = view;
    const { n } = state;
    if (command.type === 'place') return `${sizeName(n, command.size)}を${ptName(n, command.pt)}`;
    return `${ptName(n, command.from)}の${sizeName(n, sizeOf(topOf(state, command.from)))}を${ptName(n, command.to)}へ`;
}

// 遊び方とタイトルの小さな盤
const mini = (moves, { cls = '', marks = {} } = {}) => {
    const state = moves.reduce((s, m) => applyTo(s, m), createState('3'));
    return `<span class="mini ${cls}" aria-hidden="true" style="--n:3">${cellsHtml(state, { marks })}</span>`;
};
const P = (size, pt) => ({ type: 'place', size, pt });

export const titleArt = () => mini([P(3, 4), P(2, 0), P(1, 2), P(3, 6), P(2, 1)], { cls: 'big' });

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>盤の上に見えている自分の駒を、縦・横・ななめの一列に並べると勝ちです。3×3では3つ、4×4では4つです。赤が先手です。</p>
        ${mini([P(1, 0), P(1, 3), P(2, 4), P(2, 6), P(3, 8)])}
        <h3 data-tab="手番">置くか、動かす</h3>
        <p>3×3では、大・中・小の駒を2個ずつ持ちます。番が来たら、次のどちらかをします。</p>
        <p>・手持ちの駒を、空きマスか、<b>自分より小さい駒の上</b>に置く（相手の駒にもかぶせられます）</p>
        <p>・盤の、いちばん上にある自分の駒を、空きマスか小さい駒の上へ動かす。元のマスには戻せません</p>
        ${mini([P(1, 4), P(2, 4)])}
        <p>下に隠れた駒は、マスの下の小さな字で分かります。</p>
        <h3 data-tab="相手の列">持ち上げて相手の列が出たら</h3>
        <p>駒を持ち上げると下の駒が出て、相手の列ができることがあります。そのときは<b>相手の列を先に見ます</b>。行き先で、その列の駒のどれかにかぶせて崩せなければ、相手の勝ちです。自分の列が同時にできても同じです。</p>
        <h3 data-tab="4×4">4×4の四目</h3>
        <p>駒は大きさ4段で、大・中・小・極小の重なりを3組持ちます。手持ちからは、重なりのいちばん上（大きい順）だけを出せます。手持ちの駒は空きマスに置きます。ただし、相手があと1つで四目の列の駒には、かぶせて置けます。</p>
        <h3 data-tab="引き分け">引き分け</h3>
        <p>同じ局面（手番も同じ）が3回出たとき、または手番が150番続いたときは引き分けです。打てる手がなくなった側は負けです。</p>`;
}
