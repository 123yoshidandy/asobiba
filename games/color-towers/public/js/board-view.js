/**
 * カミサドの盤の描き方と、押したときの動き
 * マスと塔の色には、それぞれ印（● ▲ ■ ◆ ★ ✚ ♥ ☾）を付ける（色だけに頼らない）。黒の塔は角丸の四角、白の塔は丸
 * 選び方：塔 → 行き先（動かす塔が決まっているときは、行き先だけでよい）
 */

import { BOARD, TINT_NAMES, MARKS, COLOR_NAME, createState, ownerOf, tintOf, pieceFor, cellName, tintLabel, pushOf, applyTo, rowOf, colOf } from './rules.js';

export const TITLE = 'カミサド';
export const STEP_NAMES = { play: '手番', next: '次へ' };
export const TINT_HEX = ['#e8862a', '#2f6fd0', '#8a4fc0', '#dd6c9f', '#e3bd1f', '#cc322c', '#2a8f47', '#8a5a33'];

const SHAPES = [
    '<circle cx="50" cy="50" r="34"/>',
    '<path d="M50 14 86 80H14z"/>',
    '<path d="M20 20h60v60H20z"/>',
    '<path d="M50 10 84 50 50 90 16 50z"/>',
    '<path d="M50 10l11 27 29 2-22 19 7 29-25-16-25 16 7-29-22-19 29-2z"/>',
    '<path d="M37 14h26v23h23v26H63v23H37V63H14V37h23z"/>',
    '<path d="M50 86C10 60 8 36 20 24c10-10 24-7 30 5 6-12 20-15 30-5 12 12 10 36-30 62z"/>',
    '<path d="M64 12a40 40 0 1 0 22 62A34 34 0 0 1 64 12z"/>'
];
export const markSvg = (tint, cls = 'mk') => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">${SHAPES[tint]}</svg>`;

export function towerSvg(color, tint, sumo = false) {
    const body = color === 1
        ? '<rect x="6" y="6" width="88" height="88" rx="20" fill="#17171c" stroke="#fbf7ee" stroke-width="6"/>'
        : '<circle cx="50" cy="50" r="45" fill="#fbf7ee" stroke="#17171c" stroke-width="6"/>';
    // 一度ゴールした塔は、金色の輪
    const ring = sumo ? '<circle cx="50" cy="50" r="33" fill="none" stroke="#ffcf3d" stroke-width="7" stroke-dasharray="12 5"/>' : '';
    return `<svg class="stone tower" viewBox="0 0 100 100" aria-hidden="true">${body}<circle cx="50" cy="50" r="28" fill="${TINT_HEX[tint]}"/>${ring}<g transform="translate(29 29) scale(.42)" fill="#fff" stroke="#17171c" stroke-width="5">${SHAPES[tint]}</g></svg>`;
}

export const pieceIcon = (color) => `<svg class="stone c${color}" viewBox="0 0 100 100" aria-hidden="true">${color === 1
    ? '<rect x="8" y="8" width="84" height="84" rx="20" fill="#17171c" stroke="#fbf7ee" stroke-width="7"/>'
    : '<circle cx="50" cy="50" r="42" fill="#fbf7ee" stroke="#17171c" stroke-width="7"/>'}</svg>`;

export const stockText = (view, color) => (view.state.match > 1 ? `${view.state.score[color - 1]} / ${view.state.match}点` : color === 1 ? '下から上へ' : '上から下へ');

const needTint = (view) => (view.state.color === null ? null : view.state.color);

function cellHtml(view, i, { marks, act, anim, flip }) {
    const { state } = view;
    const piece = state.board[i];
    const color = ownerOf(piece);
    let style = `--tint:${TINT_HEX[BOARD[i]]}`;
    const from = anim?.[i];
    if (from !== undefined) {
        const dx = colOf(from) - colOf(i);
        const dy = rowOf(from) - rowOf(i);
        style += `;--dx:${flip ? -dx : dx};--dy:${flip ? -dy : dy}`;
    }
    const tower = piece ? `<span class="piece${from === undefined ? '' : ' anim'}">${towerSvg(color, tintOf(piece), state.sumo[piece])}</span>` : '';
    const cls = `cell ${marks?.[i] ?? ''}`;
    const note = [`${TINT_NAMES[BOARD[i]]}のマス`,
        piece ? `${COLOR_NAME[color]}の${TINT_NAMES[tintOf(piece)]}の塔${state.sumo[piece] ? '（押せる塔）' : ''}` : '',
        cls.includes('target') ? '行き先' : '', cls.includes('push') ? '押せます' : ''].filter(Boolean).join('。');
    const inner = `<span class="spot">${markSvg(BOARD[i])}</span>${tower}`;
    return act
        ? `<button type="button" class="${cls}" style="${style}" data-act="cell" data-pt="${i}" aria-label="${cellName(i)} ${note}">${inner}</button>`
        : `<span class="${cls}" style="${style}">${inner}</span>`;
}

const gridHtml = (view, opts = {}) => `<div class="grid">${Array.from({ length: 64 }, (_, i) => cellHtml(view, opts.flip ? 63 - i : i, opts)).join('')}</div>`;

// 選んでいる塔の色（動かす塔が決まっていれば、それ）
const chosen = (view, pick) => needTint(view) ?? pick?.color ?? null;

export function render({ board, view, active, pick, hint, fresh, flip }) {
    const { state } = view;
    const marks = {};
    const anim = {};
    const add = (i, cls) => { marks[i] = `${marks[i] ?? ''} ${cls}`; };
    const last = view.lastMove?.command;
    const mover = last && last.type !== 'next' ? view.lastMove : null;
    if (mover) {
        const color = mover.seat === view.firstSeat ? 1 : 2;
        const at = state.board.indexOf(pieceFor(color, last.color));
        if (at >= 0) {
            add(at, 'last');
            if (mover.from !== undefined) {
                add(mover.from, 'from');
                if (fresh) anim[at] = mover.from;
            }
        }
    }
    const tint = chosen(view, pick);
    if (!state.winner && tint !== null) {
        const at = state.board.indexOf(pieceFor(state.turn, tint));
        if (at >= 0) add(at, 'selected');
    }
    if (active && !state.winner) {
        if (needTint(view) === null) view.legal.forEach(c => add(state.board.indexOf(pieceFor(state.turn, c.color)), 'movable'));
        view.legal.filter(c => c.color === tint).forEach((c) => {
            if (c.type === 'move') add(c.to, 'target');
            else add(pushOf(state, c.color).at, 'push');
        });
    }
    if (hint && hint.type !== 'next') {
        const at = state.board.indexOf(pieceFor(state.turn, hint.color));
        add(at, 'recommended');
        add(hint.type === 'move' ? hint.to : pushOf(state, hint.color)?.at, 'recommended');
    }
    const next = active && state.winner
        ? `<button type="button" class="btn primary next-btn" data-act="next">次の対局へ（${state.round + 1}局目）</button>` : '';
    board.innerHTML = gridHtml(view, { flip, marks, anim, act: true }) + next;
}

export function guideText(view, pick) {
    const { state } = view;
    if (state.winner) return `${COLOR_NAME[state.winner]}がこの対局を取りました`;
    const skipped = state.passes.length ? '動けない塔があったので、番が移りました。' : '';
    const tint = needTint(view);
    if (tint !== null) return `${skipped}<b class="tint">${markSvg(tint, 'mk inline')}${TINT_NAMES[tint]}</b>の塔を動かします`;
    if (pick) return '行き先を押してください';
    return '最初に動かす塔を選んでください';
}

export function onTap(view, pick, data) {
    if (data.act === 'next') return { command: { type: 'next' } };
    if (view.state.winner) return null;
    const i = Number(data.pt);
    const tint = chosen(view, pick);
    const found = view.legal.find(c => c.color === tint && (c.type === 'move' ? c.to === i : pushOf(view.state, c.color)?.at === i));
    if (found) return { command: found };
    const piece = view.state.board[i];
    if (ownerOf(piece) === view.state.turn) {
        const own = tintOf(piece);
        if (needTint(view) !== null) return own === needTint(view) ? { pick: null } : { error: `今は${tintLabel(needTint(view))}の塔を動かします`, pick };
        if (!view.legal.some(c => c.color === own)) return { error: 'その塔は動けません', pick };
        return { pick: pick?.color === own ? null : { color: own } };
    }
    return { error: tint === null ? '先に塔を選んでください' : 'そこへは進めません', pick };
}

export const hintPick = (view, command) => (command.type === 'next' ? null : { color: command.color });

export function commandText(view, command) {
    if (command.type === 'next') return '次の対局へ';
    if (command.type === 'push') return `${tintLabel(command.color)}の塔で押す`;
    return `${tintLabel(command.color)}の塔を ${cellName(command.to)} へ`;
}

// ---- タイトルと遊び方の図 ----

const sample = (state) => ({ state, lastMove: null });
const mini = (state, marks = {}, cls = '') => `<div class="mini ${cls}" aria-hidden="true">${gridHtml(sample(state), { marks })}</div>`;

export function titleArt() {
    return mini(createState(), {}, 'big');
}

export function helpHtml() {
    const start = createState();
    const one = applyTo(start, { type: 'move', color: BOARD[59], to: 35 });
    const reach = { 59: 'selected' };
    [51, 43, 35, 27, 19, 11, 50, 41, 32, 52, 45, 38, 31].forEach((i) => { reach[i] = 'target'; });
    return `
        <h3 data-tab="目的">目的</h3>
        <p>自分の8つの塔のどれか1つを、<b>相手の端の列</b>に届けたら勝ちです。黒（四角い塔・下から）が先手、白（丸い塔・上から）が後手です。</p>
        ${mini(start)}
        <p>マスは8色で、色ごとの印（${MARKS.map((m, i) => `${m}${TINT_NAMES[i]}`).join(' ')}）が付いています。塔の色は、始めに立っているマスの色です。</p>
        <h3 data-tab="進み方">進み方</h3>
        <p>塔は、<b>まっすぐ前か斜め前</b>へ、空いているマスを何マスでも進めます。飛び越えられません。横と後ろには進めません。</p>
        ${mini(start, reach)}
        <h3 data-tab="色の指定">次に動かす塔</h3>
        <p>塔が止まった<b>マスの色</b>で、相手が次に動かす塔が決まります。下の図では、黒の塔が${tintLabel(BOARD[35])}のマスに止まったので、白は${tintLabel(BOARD[35])}の塔を動かします。</p>
        ${mini(one, { 35: 'last', [one.board.indexOf(pieceFor(2, BOARD[35]))]: 'selected' })}
        <p>その塔が動けないときは、止まったまま、<b>いま立っているマスの色</b>で相手の番になります。両者とも動けなくなったら、<b>最後に塔を動かした側の負け</b>です。</p>
        <h3 data-tab="3点先取">3点先取</h3>
        <p>ゴールすると1点で、次の対局は負けた側が先に指します。塔の並びは最初に戻ります。</p>
        <p>ゴールした塔には金の輪が付き、次の対局から<b>押せる塔</b>になります。進めるのは5マスまで。真ん前の相手の塔（輪のないもの）を、その先が空いていれば1マス押せます。押された側は1回休みで、押した側は、押された塔が止まったマスの色の塔を続けて動かします。輪の塔でゴールすると2点です。</p>`;
}
