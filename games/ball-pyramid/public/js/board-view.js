/**
 * 玉積みピラミッドの盤の描き方と、押したときの動き（真上から見た図。上の段ほど中央に寄る）
 * 黒の玉には白い十字を付ける（色の濃さだけに頼らない）。上の段の玉には段の数を書く
 */

import { SPOTS, APEX, ptName, COLOR_NAME, playable, isFree, createState, applyTo } from './rules.js';

export const TITLE = '玉積みピラミッド';
export const STEP_NAMES = { move: '置く', take: '戻す' };

const FILL = { 1: '#f4efe2', 2: '#2a2a33' };
const ball = (color, level = 0) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="${FILL[color]}" stroke="${color === 1 ? '#5a4a30' : '#fff'}" stroke-width="5"/><ellipse cx="36" cy="30" rx="13" ry="9" fill="#fff" opacity="${color === 1 ? '.9' : '.35'}"/>${color === 2 ? '<path d="M50 34V66M34 50H66" stroke="#fff" stroke-width="8"/>' : ''}${level ? `<text x="72" y="82" text-anchor="middle" font-size="30" font-weight="800" fill="${color === 1 ? '#3b2a10' : '#fff'}">${level + 1}</text>` : ''}</svg>`;

export const pieceIcon = (color) => ball(color);
export const stockText = (view, color) => `持ち玉 ${view.state.reserve[color - 1]}`;

const place = (pt) => {
    const { level, r, c } = SPOTS[pt];
    return `left:${(c + 0.5 + level / 2) * 25}%;top:${(r + 0.5 + level / 2) * 25}%;z-index:${level + 1}`;
};

function spotsHtml(state, { marks = {}, act = false, fresh = null } = {}) {
    return SPOTS.map(({ level }, pt) => {
        const v = state.pts[pt];
        if (!v && !playable(state, pt)) return '';
        const classes = ['pt', `lv${level}`, v ? 'full' : 'empty', pt === APEX ? 'apex' : '', marks[pt] ?? ''].join(' ');
        const piece = v ? `<span class="piece${fresh === pt ? ' anim' : ''}">${ball(v, level)}</span>` : '';
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const body = `${piece}${star}`;
        if (!act) return `<span class="${classes}" style="${place(pt)}">${body}</span>`;
        const content = v ? `${COLOR_NAME[v]}の玉${isFree(state, pt) ? '' : '（上に玉あり）'}` : '空き';
        return `<button type="button" class="${classes}" style="${place(pt)}" data-act="pt" data-pt="${pt}" aria-label="${ptName(pt)}（${content}）">${body}</button>`;
    }).join('');
}

const targetOf = (c) => (c.type === 'raise' ? c.to : c.pt);

export function render({ board, tray, view, active, pick, hint, fresh }) {
    const { state } = view;
    const marks = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        if (view.step === 'take') view.legal.forEach(c => { if (c.type === 'take') add(c.pt, 'movable'); });
        else {
            view.legal.forEach(c => { if (c.type === 'raise') add(c.from, 'movable'); });
            if (pick) {
                add(pick.from, 'selected');
                view.legal.filter(c => c.type === 'raise' && c.from === pick.from).forEach(c => add(c.to, 'target'));
            } else view.legal.forEach(c => { if (c.type === 'place') add(c.pt, 'open'); });
        }
    }
    if (hint) [hint.pt, hint.from, hint.to].forEach(pt => { if (pt !== undefined) add(pt, 'recommended'); });
    const last = view.lastMove?.command;
    const lastPt = last && last.type !== 'take' && last.type !== 'done' ? targetOf(last) : null;
    if (lastPt !== null) add(lastPt, 'last');
    board.innerHTML = spotsHtml(state, { marks, act: true, fresh: fresh ? lastPt : null });
    tray.hidden = false;
    const canDone = active && view.legal.some(c => c.type === 'done');
    tray.innerHTML = view.step === 'take'
        ? `<button type="button" class="btn secondary done-btn${hint?.type === 'done' ? ' recommended' : ''}" data-act="done" ${canDone ? '' : 'disabled'}>戻すのを終える</button>`
        : '';
}

export function guideText(view, pick) {
    if (view.step === 'take') return view.state.taken === 0 ? '自分の玉を戻してください（1個か2個）' : 'もう1個戻すか、終えてください';
    if (pick) return '積み直す先を押してください';
    return view.legal.some(c => c.type === 'raise') ? '置き場か、積み直す玉を選ぶ' : '置き場を押してください';
}

export function onTap(view, pick, data) {
    if (data.act === 'done') return view.legal.some(c => c.type === 'done') ? { command: { type: 'done' } } : { error: '先に1個戻してください' };
    const pt = Number(data.pt);
    if (view.step === 'take') {
        const found = view.legal.find(c => c.type === 'take' && c.pt === pt);
        return found ? { command: found } : { error: '上に何も載っていない自分の玉を選んでください' };
    }
    const found = view.legal.find(c => (pick ? c.type === 'raise' && c.from === pick.from && c.to === pt : c.type === 'place' && c.pt === pt));
    if (found) return { command: found };
    if (view.legal.some(c => c.type === 'raise' && c.from === pt)) return { pick: pick?.from === pt ? null : { from: pt } };
    return { error: pick ? 'そこへは積めません' : 'そこには置けません', pick: null };
}

export const hintPick = (view, command) => (command.type === 'raise' ? { from: command.from } : null);

export function commandText(view, command) {
    if (command.type === 'place') return `${ptName(command.pt)}に置く`;
    if (command.type === 'raise') return `${ptName(command.from)}の玉を${ptName(command.to)}へ積む`;
    if (command.type === 'take') return `${ptName(command.pt)}の玉を戻す`;
    return '戻すのを終える';
}

// 遊び方とタイトルの小さな盤
const sample = (pts) => pts.reduce((s, pt) => applyTo(s, { type: 'place', pt }), createState());
const mini = (state, cls = '') => `<span class="mini ${cls}" aria-hidden="true">${spotsHtml(state)}</span>`;

export const titleArt = () => mini(sample([5, 6, 9, 0, 10, 3, 1, 2, 16]), 'big');

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>玉を積んで4段のピラミッドを作ります。<b>頂上</b>に置いた人の勝ちです。<b>持ち玉を使い切って</b>打つ手がなくなったら負けです。玉は15個ずつで、白が先手です。</p>
        ${mini(sample([5, 6, 9, 0, 10, 3, 1, 2, 16]))}
        <h3 data-tab="置く">置く・積み直す</h3>
        <p>番が来たら、持ち玉を1個、空いている置き場に置きます。上の段は、下の4つがそろった四角の上にだけ置けます。</p>
        <p>代わりに、盤の自分の玉（上に何も載っていないもの）を、<b>より高い段</b>へ積み直せます。持ち玉が減らないので得です。</p>
        <h3 data-tab="戻す">四角をそろえて戻す</h3>
        <p>自分の色だけで四角（2×2の4個）ができたら、上に何も載っていない自分の玉を<b>1個か2個</b>、手もとに戻します。いま置いた玉も戻せます。</p>
        ${mini(sample([0, 8, 1, 12, 4, 15, 5]))}
        <p>「四角と列」では、いちばん下の4つ並びと、2段目の3つ並びをそろえたときも戻せます。</p>
        <h3 data-tab="引き分け">引き分け</h3>
        <p>同じ局面（手番も同じ）が3回出たとき、または手番が200回になったときは引き分けです。</p>`;
}
