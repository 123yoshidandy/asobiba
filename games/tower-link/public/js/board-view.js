/**
 * つながりの塔の盤の描き方と、押したときの動き
 * 白の塔は丸、黒の塔は八角形（色だけに頼らない）。赤い芯は ◆。塔の数字は高さ
 */

import { pic } from './help-pictures.js';
import { boardOf, ptName, COLOR_NAME, CORE, createState, scoreOf } from './rules.js';

export const TITLE = 'つながりの塔';
export const STEP_NAMES = { move: '手番' };

// 列の間隔は、点の間隔の1.15倍（押しやすくする。直線は直線のまま）
const COL = 1.15;
const sizeOfBoard = (b) => [5 * COL, b.rows];
const pos = (b, pt) => {
    const [x, y2] = b.spots[pt];
    return [(x + 0.5) * COL, y2 / 2 + 0.5];
};

const linesSvg = (b) => {
    const [w, h] = sizeOfBoard(b);
    const d = b.next.flatMap((list, pt) => list.map((to) => {
        if (to <= pt) return '';
        const [x1, y1] = pos(b, pt);
        const [x2, y2] = pos(b, to);
        return `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`;
    })).join('');
    return `<svg class="grid-lines" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}"/></svg>`;
};

const SHAPE = {
    1: '<circle cx="50" cy="50" r="45" fill="#f4efe2" stroke="#3b2a10" stroke-width="7"/>',
    2: '<path d="M31 5H69L95 31V69L69 95H31L5 69V31Z" fill="#22242c" stroke="#fff" stroke-width="7"/>',
    3: '<path d="M50 4L96 50L50 96L4 50Z" fill="#c8343c" stroke="#fff" stroke-width="6"/>'
};
const tower = (top, height, core) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true">${SHAPE[top]}<text x="50" y="66" text-anchor="middle" font-size="46" font-weight="800" fill="${top === 1 ? '#22242c' : '#fff'}">${top === CORE && height === 1 ? '芯' : height}</text>${core && top !== CORE ? '<path d="M78 2L98 22L78 42L58 22Z" fill="#c8343c" stroke="#fff" stroke-width="4"/>' : ''}</svg>`;

export const pieceIcon = (color) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true">${SHAPE[color]}</svg>`;

export const stockText = (view, color) => {
    const { h, top } = view.state;
    return `駒 ${h.reduce((n, v, pt) => n + (top[pt] === color ? v : 0), 0)}`;
};

const contentName = (state, pt) => (state.h[pt]
    ? `${state.top[pt] === CORE ? '赤い芯' : `${COLOR_NAME[state.top[pt]]}の塔`}、高さ${state.h[pt]}${state.core[pt] && state.top[pt] !== CORE ? '、芯あり' : ''}`
    : '空き');

function spotsHtml(state, { marks = {}, act = false, fresh = null } = {}) {
    const b = boardOf(state);
    const [w, h] = sizeOfBoard(b);
    return b.spots.map((_, pt) => {
        const [x, y] = pos(b, pt);
        const classes = ['pt', state.h[pt] ? '' : 'gone', marks[pt] ?? ''].join(' ');
        const piece = state.h[pt] ? `<span class="piece${fresh === pt ? ' anim' : ''}">${tower(state.top[pt], state.h[pt], state.core[pt])}</span>` : '';
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const style = `left:${(x / w * 100).toFixed(2)}%;top:${(y / h * 100).toFixed(2)}%;width:${(100 / w).toFixed(2)}%`;
        const body = `${piece}${star}`;
        if (!act) return `<span class="${classes}" style="${style}">${body}</span>`;
        return `<button type="button" class="${classes}" style="${style}" data-act="pt" data-pt="${pt}" aria-label="${ptName(state, pt)}（${contentName(state, pt)}）">${body}</button>`;
    }).join('');
}

const boardHtml = (state, options) => `${linesSvg(boardOf(state))}${spotsHtml(state, options)}`;
const ratio = (state) => sizeOfBoard(boardOf(state))[0] / sizeOfBoard(boardOf(state))[1];

export function render({ board, view, active, pick, hint, fresh }) {
    const { state } = view;
    const marks = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        view.legal.forEach(c => add(c.from, 'movable'));
        if (pick) {
            add(pick.from, 'selected');
            view.legal.filter(c => c.from === pick.from).forEach(c => add(c.to, 'target'));
        }
    }
    if (hint) [hint.from, hint.to].forEach(pt => add(pt, 'recommended'));
    const last = view.lastMove?.command;
    if (last) {
        add(last.from, 'last');
        add(last.to, 'last');
    }
    board.style.setProperty('--ratio', ratio(state).toFixed(4));
    board.innerHTML = boardHtml(state, { marks, act: true, fresh: fresh ? last?.to ?? null : null });
}

// 結果の内訳 [白, 黒]（盤に残った自分の塔の駒の数）。数えない終わり方は null
export const resultScore = (view) => (view.reason === 'score' ? [1, 2].map(color => scoreOf(view.state, color)) : null);

// 相手（か自分）が動かせず番が飛んだときの知らせ。飛んでいなければ ''
export function passText(view, hotseat) {
    if (view.over || view.lastMove?.seat !== view.current) return '';
    const skipped = 1 - view.current;
    const who = hotseat || view.you === null ? COLOR_NAME[skipped === view.firstSeat ? 1 : 2] : view.you === skipped ? 'あなた' : '相手';
    return `${who}は動かせる塔がないので、番を飛ばしました`;
}

export const guideText = (view, pick) => (pick ? '高さの分だけ先の塔を押す' : '動かす塔を選んでください');

export function onTap(view, pick, data) {
    const pt = Number(data.pt);
    const found = pick && view.legal.find(c => c.from === pick.from && c.to === pt);
    if (found) return { command: found };
    if (view.legal.some(c => c.from === pt)) return { pick: pick?.from === pt ? null : { from: pt } };
    return { error: pick ? 'そこへは動かせません' : 'その塔は動かせません', pick: null };
}

export const hintPick = (view, command) => ({ from: command.from });

export const commandText = (view, command) => `${ptName(view.state, command.from)}の塔を${ptName(view.state, command.to)}へ`;

// 遊び方とタイトルの小さな盤
export const miniBoard = (state, marks = {}) => `<span class="mini" aria-hidden="true" style="--ratio:${ratio(state).toFixed(4)}">${boardHtml(state, { marks })}</span>`;
const mini = (state, cls = '') => `<span class="mini ${cls}" aria-hidden="true" style="--ratio:${ratio(state).toFixed(4)}">${boardHtml(state)}</span>`;

export const titleArt = () => mini(createState('small', 7), 'big');

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>塔を重ね合い、2人とも動かせなくなったとき、<b>自分の塔の駒が多い</b>ほうの勝ちです。塔は、いちばん上の駒の人のものです。白（丸）が先手です。</p>
        ${mini(createState('small', 7))}
        <h3 data-tab="動かす">高さの分だけ進む</h3>
        <p>自分の塔を、<b>高さと同じ数</b>だけ一直線に動かして、別の塔の上に載せます。途中の空いた置き場はまたげます。空いた置き場には止まれません。高い塔ほど遠くへ動きます。</p>
        ${pic('move')}
        <p>6方向をすべて囲まれた塔は、動かせません。赤い芯（◆の付いた、だれのものでもない駒）だけの塔も動かせませんが、上に載せたり、芯を含む塔を動かしたりはできます。</p>
        <h3 data-tab="消える">つながりを切る</h3>
        <p>動かしたあと、<b>赤い芯（◆）のある塔とつながっていない</b>塔は、盤から消えます。相手の塔を切り離すのがこつです。</p>
        ${pic('cut')}
        <h3 data-tab="終わり">終わり</h3>
        <p>動かせない人は番を飛ばします。2人とも動かせなくなったら、自分の塔の駒の数を比べます。同じなら引き分けです。</p>
        <p>はじめの並びは、まん中を挟んで点対称に、対局ごとに変わります。</p>`;
}
