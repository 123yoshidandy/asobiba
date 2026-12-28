/**
 * YINSHの盤の描き方と、押したときの動き
 * 白は明るい色、黒は暗い色。黒の印と輪には、まん中に白い十字を付ける（色の濃さだけに頼らない）
 */

import { pic } from './help-pictures.js';
import { PLACE, NEXT, ptName, COLOR_NAME, rowsOf, createState, applyTo, poolLeft } from './rules.js';

export const TITLE = 'YINSH';
export const STEP_NAMES = { ring: '輪を置く', move: '動かす', row: '取り除く' };

// 盤の座標：点の間隔を10。幅 96.6、高さ 110
const W = 96.6;
const H = 110;
const pos = (pt) => [W / 2 + PLACE[pt][0] * 10, H / 2 + PLACE[pt][1] * 10];

const LINES_SVG = (() => {
    const lines = [];
    for (let pt = 0; pt < PLACE.length; pt++) {
        for (let d = 0; d < 3; d++) {
            const to = NEXT[pt][d];
            if (to < 0) continue;
            const [x1, y1] = pos(pt);
            const [x2, y2] = pos(to);
            lines.push(`M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`);
        }
    }
    return `<svg class="grid-lines" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${lines.join('')}"/></svg>`;
})();

const FILL = { 1: '#f4efe2', 2: '#1b1b22' };
const cross = (color) => (color === 2 ? '<path d="M50 35V65M35 50H65" stroke="#fff" stroke-width="8"/>' : '');
const ringSvg = (color) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="38" fill="none" stroke="${color === 1 ? '#3b3b44' : '#fff'}" stroke-width="22"/><circle cx="50" cy="50" r="38" fill="none" stroke="${FILL[color]}" stroke-width="15"/>${color === 2 ? '<path d="M50 4V20M50 80V96M4 50H20M80 50H96" stroke="#fff" stroke-width="7"/>' : ''}</svg>`;
const markerSvg = (color) => `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="28" fill="${FILL[color]}" stroke="${color === 1 ? '#3b3b44' : '#fff'}" stroke-width="6"/>${cross(color)}</svg>`;

export const pieceIcon = (color) => ringSvg(color);
export const stockText = (view, color) => `輪 ${view.state.removed[color - 1]}/${view.state.target}・印 ${poolLeft(view.state)}`;

// 結果の内訳 [白, 黒]（取り除いた輪の数）。数えない終わり方は null
export const resultScore = (view) => (['rings', 'score'].includes(view.reason) ? [...view.state.removed] : null);

const contentName = (v) => (v ? `${COLOR_NAME[v > 2 ? v - 2 : v]}の${v > 2 ? '印' : '輪'}` : '空き');

function pointsHtml(state, { marks = {}, act = false, fresh = null } = {}) {
    return state.pts.map((v, pt) => {
        const [x, y] = pos(pt);
        const classes = ['pt', marks[pt] ?? ''].join(' ');
        const piece = v ? `<span class="piece${fresh === pt ? ' anim' : ''}">${v > 2 ? markerSvg(v - 2) : ringSvg(v)}</span>` : '';
        const star = marks[pt]?.includes('recommended') ? '<span class="rec" aria-hidden="true">★</span>' : '';
        const style = `left:${(x / W * 100).toFixed(2)}%;top:${(y / H * 100).toFixed(2)}%`;
        const body = `${piece}${star}`;
        if (!act) return `<span class="${classes}" style="${style}">${body}</span>`;
        return `<button type="button" class="${classes}" style="${style}" data-act="pt" data-pt="${pt}" aria-label="${ptName(pt)}（${contentName(v)}）">${body}</button>`;
    }).join('');
}

// 取り除く番で、今選んでいる5つ
const chosenRow = (view, pick) => {
    const color = view.current === view.firstSeat ? 1 : 2;
    const rows = rowsOf(view.state, color);
    return rows.find(row => row.join() === pick?.row) ?? rows[0];
};

export function render({ board, view, active, pick, hint, fresh }) {
    const { state } = view;
    const marks = {};
    const add = (pt, cls) => { marks[pt] = `${marks[pt] ?? ''} ${cls}`; };
    if (active) {
        if (view.step === 'ring') view.legal.forEach(c => add(c.pt, 'open'));
        else if (view.step === 'move') {
            view.legal.forEach(c => add(c.from, 'movable'));
            if (pick) {
                add(pick.from, 'selected');
                view.legal.filter(c => c.from === pick.from).forEach(c => add(c.to, 'target'));
            }
        } else {
            view.legal.forEach(c => add(c.ring, 'movable'));
            view.legal.forEach(c => c.row.forEach(pt => { if (!marks[pt]?.includes('rowable')) add(pt, 'rowable'); }));
            chosenRow(view, pick)?.forEach(pt => add(pt, 'chosen'));
        }
    }
    if (hint) [hint.pt, hint.from, hint.to, hint.ring, ...(hint.row ?? [])].forEach(pt => { if (pt !== undefined) add(pt, 'recommended'); });
    const last = view.lastMove?.command;
    if (last?.type === 'move') add(last.from, 'last');
    board.innerHTML = `${LINES_SVG}${pointsHtml(state, { marks, act: true, fresh: fresh ? last?.to ?? last?.pt ?? null : null })}`;
}

export function guideText(view, pick) {
    if (view.step === 'ring') return '空いている点に、輪を置いてください';
    if (view.step === 'row') return '取る5つ（印を押すと変える）を決め、自分の輪を押す';
    return pick ? '行き先の点を押してください' : '動かす輪を選んでください';
}

export function onTap(view, pick, data) {
    const pt = Number(data.pt);
    if (view.step === 'ring') {
        const found = view.legal.find(c => c.pt === pt);
        return found ? { command: found } : { error: 'そこには置けません' };
    }
    if (view.step === 'move') {
        const found = pick && view.legal.find(c => c.from === pick.from && c.to === pt);
        if (found) return { command: found };
        if (view.legal.some(c => c.from === pt)) return { pick: pick?.from === pt ? null : { from: pt } };
        return { error: pick ? 'そこへは動かせません' : '先に自分の輪を選んでください', pick: null };
    }
    const chosen = chosenRow(view, pick);
    const found = view.legal.find(c => c.ring === pt && c.row.join() === chosen.join());
    if (found) return { command: found };
    // 印を押すと、その点を含む列を順に選ぶ
    const rows = [...new Set(view.legal.filter(c => c.row.includes(pt)).map(c => c.row.join()))];
    if (!rows.length) return { error: '光っている印か、自分の輪を押してください', pick };
    return { pick: { row: rows[(rows.indexOf(chosen.join()) + 1) % rows.length] } };
}

export const hintPick = (view, command) => (command.type === 'move' ? { from: command.from } : command.type === 'row' ? { row: command.row.join() } : null);

export function commandText(view, command) {
    if (command.type === 'ring') return `${ptName(command.pt)}に輪を置く`;
    if (command.type === 'move') return `${ptName(command.from)}の輪を${ptName(command.to)}へ`;
    return `${ptName(command.row[0])}〜${ptName(command.row[4])}を取り、${ptName(command.ring)}の輪を除く`;
}

// 遊び方とタイトルの小さな盤
const SAMPLE = (() => {
    let state = createState();
    for (const pt of [30, 54, 41, 43, 20, 64, 39, 45, 32, 52]) state = applyTo(state, { type: 'ring', pt });
    return state;
})();
const stateWith = (values) => {
    const state = createState();
    Object.entries(values).forEach(([pt, v]) => { state.pts[pt] = v; });
    return state;
};
export const miniBoard = (state, marks = {}) => `<span class="mini" aria-hidden="true">${LINES_SVG}${pointsHtml(state, { marks })}</span>`;
const mini = (state, cls = '') => `<span class="mini ${cls}" aria-hidden="true">${LINES_SVG}${pointsHtml(state)}</span>`;

export const titleArt = () => mini(SAMPLE, 'big');

export function helpHtml() {
    return `
        <h3 data-tab="目的">目的</h3>
        <p>自分の色の印を一直線に<b>5つ</b>並べると、自分の輪を1つ取り除けます。<b>3回</b>取り除いたら勝ちです（「1回で勝ち」も選べます）。白が先手です。</p>
        ${mini(SAMPLE)}
        <h3 data-tab="はじめ">輪を置く</h3>
        <p>はじめに、交互に、空いている点へ輪を1つずつ置きます（5つずつ）。</p>
        <h3 data-tab="動かす">動かして裏返す</h3>
        <p>自分の輪を1つ選ぶと、その中に自分の色の印が残り、輪は<b>直線</b>に進みます。空いた点はいくつでも通れます。印の列は飛び越えられますが、<b>飛び越えたら、すぐ次の空いた点で止まります</b>。輪は飛び越えられません。飛び越えた印は、裏返ります。</p>
        ${pic('flip')}
        ${mini(stateWith({ 38: 3, 39: 4, 40: 4, 41: 3, 42: 1 }))}
        <h3 data-tab="5つ">5つ並んだら</h3>
        <p>取る5つを決めてから、取り除く自分の輪を押します。6つ以上並んだときや、列が重なるときは、印を押して取る5つを選びます。取ったあとも5つ並びが残っていれば、続けて取ります。</p>
        <p><b>両方の5つが同時にできたら</b>、手を打った人が先に取ります（それで勝てば、そこで終わりです）。相手の5つだけができたときは、相手が取ってから、相手の番になります。</p>
        <h3 data-tab="終わり">印がなくなったら</h3>
        <p>印は2人で51個です。取り除いた印は戻ります。なくなったら、取り除いた輪の多いほうの勝ちで、同じなら引き分けです。動かせる輪がない人は、手番を飛ばします。</p>`;
}
