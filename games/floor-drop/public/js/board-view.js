/**
 * アイソレーションの盤の描き方と、押したときの動き
 * 白の駒は丸、黒の駒は四角（色だけに頼らない）。落ちた床は穴にして×を書く
 */

import { pic } from './help-pictures.js';
import { around, ptName, COLOR_NAME, createState, applyTo } from './rules.js';

export const TITLE = 'アイソレーション';
export const STEP_NAMES = { move: '動く', drop: '落とす' };

const PAWN = {
    1: '<circle cx="50" cy="50" r="36" fill="#f6f1e4" stroke="#3b2a10" stroke-width="7"/><circle cx="50" cy="50" r="12" fill="#3b2a10"/>',
    2: '<rect x="17" y="17" width="66" height="66" rx="10" fill="#22242c" stroke="#fff" stroke-width="7"/><path d="M50 32V68M32 50H68" stroke="#fff" stroke-width="9"/>'
};
export const pieceIcon = (color) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true">${PAWN[color]}</svg>`;

export const stockText = (view, color) => `歩ける先 ${around(view.state, view.state.pawns[color - 1]).filter(pt => view.state.cells[pt] && !view.state.pawns.includes(pt)).length}`;

function cellsHtml(state, { marks = {}, act = false, fresh = null } = {}) {
    return state.cells.map((floor, pt) => {
        const owner = state.pawns.indexOf(pt) + 1;
        const classes = ['cell', floor ? '' : 'hole', marks[pt] ?? ''].join(' ');
        const piece = owner ? `<span class="piece${fresh === pt ? ' anim' : ''}">${pieceIcon(owner)}</span>` : floor ? '' : '<span class="cross" aria-hidden="true">×</span>';
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const body = `${piece}${star}`;
        if (!act) return `<span class="${classes}">${body}</span>`;
        const content = owner ? `${COLOR_NAME[owner]}の駒` : floor ? '床' : '穴';
        return `<button type="button" class="${classes}" data-act="cell" data-pt="${pt}" aria-label="${ptName(state, pt)}（${content}）">${body}</button>`;
    }).join('');
}

const sizeBoard = (element, state) => {
    element.style.setProperty('--w', state.w);
    element.style.setProperty('--h', state.h);
};

export function render({ board, view, active, hint, fresh }) {
    const { state } = view;
    const marks = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        if (view.step === 'move') view.legal.forEach(c => add(c.to, 'target'));
        add(state.pawns[state.turn - 1], 'selected');
    }
    if (hint) add(hint.to ?? hint.pt, 'recommended');
    const last = view.lastMove?.command;
    if (last) add(last.to ?? last.pt, 'last');
    sizeBoard(board, state);
    board.innerHTML = cellsHtml(state, { marks, act: true, fresh: fresh && last?.type === 'move' ? last.to : null });
}

export function guideText(view) {
    return view.step === 'move' ? 'となりの光るマスへ1歩' : '落とす床を1マス押してください';
}

export function onTap(view, pick, data) {
    const pt = Number(data.pt);
    const found = view.legal.find(c => (c.to ?? c.pt) === pt);
    if (found) return { command: found };
    return { error: view.step === 'move' ? 'となりの空いた床へだけ動けます' : 'その床は落とせません' };
}

export const hintPick = () => null;

export function commandText(view, command) {
    return command.type === 'move' ? `${ptName(view.state, command.to)}へ動く` : `${ptName(view.state, command.pt)}の床を落とす`;
}

// 遊び方とタイトルの小さな盤
const sample = () => [[27, 22, 12], [2, 7, 17], [22, 16, 11], [7, 8, 21]]
    .reduce((s, [, to, pt]) => applyTo(applyTo(s, { type: 'move', to }), { type: 'drop', pt }), createState('short'));
export const miniBoard = (state, marks = {}) => `<span class="mini" aria-hidden="true" style="--w:${state.w};--h:${state.h}">${cellsHtml(state, { marks })}</span>`;
const mini = (state, cls = '') => `<span class="mini ${cls}" aria-hidden="true" style="--w:${state.w};--h:${state.h}">${cellsHtml(state)}</span>`;

export const titleArt = () => mini(sample(), 'big');

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>相手の駒の周りから歩ける床をなくし、<b>動けなくしたら勝ち</b>です。白（丸）が先手です。</p>
        ${mini(sample())}
        <h3 data-tab="動く">1歩動く</h3>
        <p>番が来たら、まず自分の駒を、となりの空いた床へ1歩動かします（たて・よこ・ななめ）。</p>
        <h3 data-tab="落とす">1マス落とす</h3>
        <p>続けて、駒のない床を1マス落とします。盤のどこでもよく、いまいた床も落とせます。落ちた床（×の穴）には、もう入れません。</p>
        ${pic('turn')}
        <h3 data-tab="こつ">こつ</h3>
        <p>自分は広いほうへ、相手の周りは狭くなるように落とします。端や角に追いこむと有利です。</p>`;
}
