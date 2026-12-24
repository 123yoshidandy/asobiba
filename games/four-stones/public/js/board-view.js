/**
 * 四面押し石の盤の描き方と、押したときの動き
 * 黒の石は丸、白の石は四角（色だけに頼らない）。濃い盤・淡い盤は字でも示す
 * 選び方：(1) 自分の側の盤の石 → 行き先 (2) 印の付いた石（か、その行き先）
 */

import { RAY, ARROWS, DIR_NAMES, COLOR_NAME, createState, stoneAt, isDark, homeColor, boardName, ptName, pushOf, countOf } from './rules.js';

export const TITLE = '四面押し石';
export const STEP_NAMES = { play: '手番' };

const SHAPE = {
    1: '<circle cx="50" cy="50" r="42" fill="#17171c" stroke="#f4ecdc" stroke-width="7"/><circle cx="50" cy="50" r="13" fill="#f4ecdc"/>',
    2: '<rect x="11" y="11" width="78" height="78" rx="14" fill="#fbf7ee" stroke="#17171c" stroke-width="7"/><rect x="37" y="37" width="26" height="26" fill="#17171c"/>'
};
export const pieceIcon = (color) => `<svg class="stone c${color}" viewBox="0 0 100 100" aria-hidden="true">${SHAPE[color]}</svg>`;

export const stockText = (view, color) => `石 ${view.state.b[color - 1].reduce((s, m) => s + countOf(m), 0)}`;

// 画面の向きに合わせた向きの番号（180度回すと反対になる）
const shownDir = (dir, flip) => (flip ? (dir + 4) % 8 : dir);
const landing = (from, dir, dist) => RAY[from][dir][dist - 1];
const shortName = (view, board, flip) => {
    const bottom = homeColor(board) === (flip ? 2 : 1);
    const mine = view.players.every(p => !p.isCPU) && view.you === view.current ? COLOR_NAME[homeColor(board)] : bottom ? '手前' : '奥';
    return `${mine}・${isDark(board) ? '濃' : '淡'}`;
};

// 盤1つ分の HTML。marks[pt] はマスの class、arrows[pt] は矢印
function boardHtml(state, k, { flip = false, marks = {}, arrows = {}, caption = '', act = false, anim = {} } = {}) {
    const cells = Array.from({ length: 16 }, (_, i) => (flip ? 15 - i : i)).map((pt) => {
        const color = stoneAt(state, k, pt);
        const from = anim[pt];
        let style = '';
        if (from !== undefined) {
            const dx = (from % 4) - (pt % 4);
            const dy = Math.floor(from / 4) - Math.floor(pt / 4);
            style = ` style="--dx:${flip ? -dx : dx};--dy:${flip ? -dy : dy}"`;
        }
        const piece = color ? `<span class="piece${from === undefined ? '' : ' anim'}"${style}>${pieceIcon(color)}</span>` : '';
        const arrow = arrows[pt] ? `<span class="arrow" aria-hidden="true">${arrows[pt]}</span>` : '';
        const cls = `cell ${marks[pt] ?? ''}`;
        const note = [color ? `${COLOR_NAME[color]}の石` : '空き',
            cls.includes('second') ? '2つ目に動かせます' : '', cls.includes('target') || cls.includes('land') ? '行き先' : ''].filter(Boolean).join('。');
        const label = `${boardName(k)} ${ptName(pt)}（${note}）`;
        return act
            ? `<button type="button" class="${cls}" data-act="cell" data-board="${k}" data-pt="${pt}" aria-label="${label}">${piece}${arrow}</button>`
            : `<span class="${cls}">${piece}${arrow}</span>`;
    }).join('');
    return `<div class="bd ${isDark(k) ? 'dark' : 'light'}">${caption ? `<span class="cap">${caption}</span>` : ''}<div class="grid">${cells}</div></div>`;
}

const sameFirst = (c, pick) => c.board === pick.board && c.from === pick.from && c.dir === pick.dir && c.dist === pick.dist;

export function render({ board, view, active, pick, hint, fresh, flip }) {
    const { state } = view;
    const marks = [{}, {}, {}, {}];
    const arrows = [{}, {}, {}, {}];
    const anim = [{}, {}, {}, {}];
    const add = (k, pt, cls) => { marks[k][pt] = `${marks[k][pt] ?? ''} ${cls}`; };
    const last = view.lastMove?.command;
    if (last) {
        [[last.board, last.from], [last.board2, last.from2]].forEach(([k, from]) => {
            const to = landing(from, last.dir, last.dist);
            add(k, from, 'from');
            add(k, to, 'last');
            if (fresh) anim[k][to] = from;
        });
    }
    if (active) {
        if (!pick) view.legal.forEach(c => add(c.board, c.from, 'movable'));
        else if (pick.dir === undefined) {
            view.legal.forEach(c => add(c.board, c.from, 'movable'));
            add(pick.board, pick.from, 'selected');
            view.legal.filter(c => c.board === pick.board && c.from === pick.from)
                .forEach(c => add(c.board, landing(c.from, c.dir, c.dist), 'target'));
        } else {
            add(pick.board, pick.from, 'selected');
            const to = landing(pick.from, pick.dir, pick.dist);
            add(pick.board, to, 'land');
            arrows[pick.board][to] = '1';
            view.legal.filter(c => sameFirst(c, pick)).forEach(c => {
                add(c.board2, c.from2, 'second');
                add(c.board2, landing(c.from2, c.dir, c.dist), 'land');
                arrows[c.board2][c.from2] = ARROWS[shownDir(c.dir, flip)];
            });
        }
    }
    if (hint) {
        [[hint.board, hint.from, 'A'], [hint.board2, hint.from2, 'B']].forEach(([k, from]) => {
            add(k, from, 'recommended');
            add(k, landing(from, hint.dir, hint.dist), 'recommended');
            arrows[k][from] = ARROWS[shownDir(hint.dir, flip)];
        });
    }
    const order = flip ? [3, 2, 1, 0] : [0, 1, 2, 3];
    board.innerHTML = order.map(k => boardHtml(state, k, { flip, marks: marks[k], arrows: arrows[k], anim: anim[k], act: true, caption: shortName(view, k, flip) })).join('');
}

export function guideText(view, pick, flip) {
    if (pick?.dir !== undefined) return `矢印の石を押す（${DIR_NAMES[shownDir(pick.dir, flip)]}へ${pick.dist}）`;
    if (pick) return '行き先を押してください';
    return '手前の盤の石を選んでください';
}

export function onTap(view, pick, data) {
    const k = Number(data.board);
    const pt = Number(data.pt);
    if (pick?.dir !== undefined) {
        if (k === pick.board && pt === pick.from) return { pick: null };
        const found = view.legal.find(c => sameFirst(c, pick) && c.board2 === k && c.from2 === pt)
            ?? view.legal.find(c => sameFirst(c, pick) && c.board2 === k && landing(c.from2, c.dir, c.dist) === pt);
        if (found) return { command: found };
    } else if (pick && k === pick.board) {
        const found = view.legal.find(c => c.board === k && c.from === pick.from && landing(c.from, c.dir, c.dist) === pt);
        if (found) return { pick: { board: k, from: pick.from, dir: found.dir, dist: found.dist } };
    }
    if (view.legal.some(c => c.board === k && c.from === pt)) {
        return { pick: pick?.board === k && pick.from === pt ? null : { board: k, from: pt } };
    }
    return { error: pick?.dir !== undefined ? '矢印の付いた石を押してください' : '手前の盤の、光る石を選んでください', pick };
}

export const hintPick = () => null;

export function commandText(view, command, flip) {
    const { board, from, dir, dist, board2, from2 } = command;
    const push = pushOf(view.state, view.state.turn, board2, from2, dir, dist);
    const tail = !push ? '' : push.to < 0 ? '（押し出す）' : '（押す）';
    return `${shortName(view, board, flip)}の${ptName(from)}と${shortName(view, board2, flip)}の${ptName(from2)}を、${DIR_NAMES[shownDir(dir, flip)]}へ${dist}${tail}`;
}

// 遊び方とタイトルの小さな盤
const stateOf = (black, white) => ({ ...createState(), b: [black, white] });
const bits = (...pts) => pts.reduce((m, p) => m | 1 << p, 0);
const mini = (boards, cls = '') => `<span class="mini ${cls}" aria-hidden="true">${boards.map(([state, k, opts]) => boardHtml(state, k, opts)).join('')}</span>`;

export function titleArt() {
    const state = stateOf([bits(12, 13, 14, 15), bits(8, 13, 14, 15), bits(12, 9, 14, 15), bits(12, 13, 6, 15)],
        [bits(0, 1, 2, 3), bits(0, 5, 2, 3), bits(0, 1, 6, 3), bits(0, 1, 2)]);
    return mini([0, 1, 2, 3].map(k => [state, k, {}]), 'big');
}

export function helpHtml() {
    const start = createState();
    const one = stateOf([0, 0, bits(12, 13, 14, 15), 0], [0, 0, bits(0, 1, 2, 3), 0]);
    const two = stateOf([0, 0, 0, bits(13)], [0, 0, 0, bits(9)]);
    return `
        <h3 data-tab="目的">目的</h3>
        <p>4つの盤のうち<b>どれか1つ</b>から、相手の石をすべて押し出したら勝ちです。</p>
        ${mini([0, 1, 2, 3].map(k => [start, k, {}]))}
        <p>盤は濃い盤2つと淡い盤2つ。手前の2つが自分の側です。黒（丸の石）が先手、白（四角の石）が後手です。</p>
        <h3 data-tab="1つ目">1つ目の動き</h3>
        <p><b>自分の側の盤</b>で、自分の石を、縦・横・ななめのどれかに1マスか2マス動かします。石を飛び越えることも、押すこともできません。</p>
        ${mini([[one, 2, { marks: { 13: 'selected', 5: 'land' }, arrows: { 13: '↑' } }]])}
        <h3 data-tab="2つ目">2つ目の動き</h3>
        <p><b>色の違う盤</b>（1つ目が濃い盤なら淡い盤。どちらの側でもよい）で、<b>同じ向きに同じ距離</b>だけ、自分の石を動かします。</p>
        <p>この動きでは、相手の石を<b>1つだけ</b>押せます。2つ続けて並んだ石や、自分の石は押せません。押した石が盤の外に出たら、取り除きます。</p>
        ${mini([[two, 3, { marks: { 13: 'second', 5: 'land' }, arrows: { 13: '↑' } }]])}
        <p>2つの動きが両方できる組だけを打てます。</p>
        <h3 data-tab="終わり">終わりと引き分け</h3>
        <p>打てる手がなくなった側は負けです。同じ局面（手番も同じ）が3回出るか、手番が200回続いたら引き分けです。</p>`;
}
