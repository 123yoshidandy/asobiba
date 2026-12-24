/**
 * おしならべの盤の描き方と、押したときの動き
 * 印は ◯ と ✕ の形で分ける（色だけに頼らない）
 */

import { COLOR_NAME, ptName, createState, applyTo, winningLine, isEdge } from './rules.js';

export const TITLE = 'おしならべ';
export const STEP_NAMES = { play: '手番' };

const SHAPE = {
    0: '',
    1: '<circle cx="50" cy="50" r="24" fill="none" stroke="#c4321f" stroke-width="13"/>',
    2: '<path d="M28 28L72 72M72 28L28 72" stroke="#14508f" stroke-width="13" stroke-linecap="round"/>'
};

export const pieceIcon = (mark) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="9" width="88" height="88" rx="16" fill="rgba(0,0,0,.35)"/><rect x="6" y="5" width="88" height="88" rx="16" fill="#f3e4c4"/>${SHAPE[mark]}</svg>`;

export const stockText = (view, color) => `盤に ${view.state.cells.filter(v => v === color).length}個`;

const markName = (v) => (v ? `${COLOR_NAME[v]}の駒` : '無印の駒');

// 押し込む向き（to の端から、from のあった方へ）
const arrowOf = (from, to) => {
    const dx = from % 5 - to % 5;
    const dy = Math.floor(from / 5) - Math.floor(to / 5);
    if (dy === 0) return dx > 0 ? '▶' : '◀';
    return dy > 0 ? '▼' : '▲';
};

function cellsHtml(state, { marks = {}, arrows = {}, act = false, lastPt = null, winPts = [], fresh = false } = {}) {
    return state.cells.map((v, pt) => {
        const classes = ['cell', marks[pt] ?? '', winPts.includes(pt) ? 'win' : '', pt === lastPt ? 'last' : ''].join(' ');
        const arrow = arrows[pt] ? `<span class="arrow" aria-hidden="true">${arrows[pt]}</span>` : '';
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const body = `<span class="piece${fresh && pt === lastPt ? ' anim' : ''}">${pieceIcon(v)}</span>${arrow}${star}`;
        const label = `${ptName(pt)}（${markName(v)}${arrows[pt] ? '。ここから押し込める' : ''}）`;
        return act
            ? `<button type="button" class="${classes}" data-act="cell" data-pt="${pt}" aria-label="${label}">${body}</button>`
            : `<span class="${classes}">${body}</span>`;
    }).join('');
}

export function render({ board, view, active, pick, hint, fresh }) {
    const { state } = view;
    const marks = {};
    const arrows = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        view.legal.forEach(c => add(c.from, 'movable'));
        if (pick) {
            add(pick.from, 'selected');
            view.legal.filter(c => c.from === pick.from).forEach(c => {
                add(c.to, 'target');
                arrows[c.to] = arrowOf(c.from, c.to);
            });
        }
    }
    if (hint) {
        add(hint.from, 'recommended');
        add(hint.to, 'recommended');
    }
    const winner = view.over ? winningLine(state, view.winner === null ? 1 : view.winner === view.firstSeat ? 1 : 2) : null;
    board.innerHTML = cellsHtml(state, { marks, arrows, act: true, lastPt: view.lastMove?.command.to ?? null, winPts: winner ?? [], fresh });
}

export function guideText(view, pick) {
    return pick ? '押し込む端（矢印）を選んでください' : '外周の、無印か自分の印の駒を選んでください';
}

export function onTap(view, pick, data) {
    const pt = Number(data.pt);
    if (pick) {
        const found = view.legal.find(c => c.from === pick.from && c.to === pt);
        if (found) return { command: found };
        if (pick.from === pt) return { pick: null };
    }
    if (view.legal.some(c => c.from === pt)) return { pick: { from: pt } };
    return { error: isEdge(pt) ? '相手の印の駒は抜けません' : '抜けるのは外周の駒だけです', pick: null };
}

export const hintPick = (view, command) => ({ from: command.from });
export const commandText = (view, { from, to }) => `${ptName(from)}を抜いて、${ptName(to)}から押し込む`;

const mini = (moves, { cls = '', marks = {}, arrows = {} } = {}) => {
    const state = moves.reduce((s, [from, to]) => applyTo(s, { from, to }), createState());
    return `<span class="mini ${cls}" aria-hidden="true">${cellsHtml(state, { marks, arrows })}</span>`;
};
const SAMPLE = [[0, 4], [20, 0], [1, 4], [20, 24], [2, 4]];

export const titleArt = () => mini(SAMPLE, { cls: 'big' });

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>自分の印を、縦・横・ななめに<b>5つ</b>並べたら勝ちです。◯が先手です。盤の25個の駒は、最初はどれも無印です。</p>
        ${mini(SAMPLE)}
        <h3 data-tab="手番">抜いて押し込む</h3>
        <p>番が来たら、<b>外周の、無印か自分の印の駒</b>を1つ抜きます。自分の印にして、同じ行か列の<b>別の端</b>から押し込みます。抜いた場所へは戻せません。</p>
        <p>駒を押すと、押し込める端に矢印が出ます。</p>
        ${mini([], { marks: { 2: 'selected', 0: 'target', 4: 'target', 22: 'target' }, arrows: { 0: '▶', 4: '◀', 22: '▲' } })}
        <h3 data-tab="勝ち負け">相手の5つができたら</h3>
        <p>押し込んだ結果、<b>相手の5つ</b>ができたら、相手の勝ちです。自分の5つが同時にできても同じです。</p>
        <h3 data-tab="引き分け">引き分け</h3>
        <p>同じ局面（手番も同じ）が3回出たとき、または手番が200番続いたときは引き分けです。抜ける駒がなくなった側は負けです。</p>`;
}
