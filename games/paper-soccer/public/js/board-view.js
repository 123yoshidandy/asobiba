/**
 * 盤の描き方と、押したときの動き
 * 線は持ち主を色と線の形で見分ける（先手は青の実線、後手は赤の点線）。行き先は丸で、続けて引ける点は二重の丸
 * flip のときは盤を180度回して、自分がねらうゴールを上にする
 */

import { fieldOf, createState, step, bounces, directionName, COLOR_NAMES } from './rules.js';

export const TITLE = '紙サッカー';

const S = 100;
const STYLE = { 1: '青の実線', 2: '赤の点線' };

const placer = (board, flip) => {
    const field = fieldOf(board);
    return (i) => {
        const x = field.xOf(i);
        const y = field.yOf(i);
        return flip ? [(field.w - x) * S, (field.h - y) * S] : [x * S, y * S];
    };
};

export function onTap(view, pick, data) {
    const move = view.legal.find(c => c.to === Number(data.pt));
    return move ? { command: move } : null;
}

export const hintPick = () => null;

// ねらうゴールの向き（画面の上か下）
const aim = (color, flip) => ((color === 1) !== flip ? '上' : '下');

export function guideText(view, pick, flip = false) {
    const color = view.state.turn;
    const again = view.lastMove && view.lastMove.seat === view.current;
    return `${again ? 'もう1本引けます' : '線の先を押します'}（${aim(color, flip)}のゴールへ）`;
}

export function commandText(view, command, flip = false) {
    return `${directionName(view.state.board, view.state.ball, command.to, flip)}へ引く`;
}

export const supplyHtml = () => '';

export function stockText(view, seatColor) {
    return STYLE[seatColor];
}

const ballShape = (x, y) => `<circle cx="${x}" cy="${y}" r="24" fill="#fff" stroke="#222" stroke-width="6"/><circle cx="${x}" cy="${y}" r="9" fill="#222"/>`;

const segment = ([ax, ay], [bx, by], color, extra = '') => `<line class="path p${color}${extra}" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}"/>`;

// 盤の地：方眼・壁・ゴール
function ground(board, flip) {
    const { w, h, low, high } = fieldOf(board);
    const W = w * S;
    const H = h * S;
    let out = `<rect class="turf" x="0" y="0" width="${W}" height="${H}"/>`;
    for (let x = 1; x < w; x++) out += `<line class="rule" x1="${x * S}" y1="0" x2="${x * S}" y2="${H}"/>`;
    for (let y = 1; y < h; y++) out += `<line class="rule" x1="0" y1="${y * S}" x2="${W}" y2="${y * S}"/>`;
    const goalOf = (top) => {
        // 上のゴールに入れる側
        const color = top !== flip ? 1 : 2;
        const y = top ? -S : H;
        return `<rect class="goal g${color}" x="${low * S}" y="${y}" width="${(high - low) * S}" height="${S}"/><text class="goal-text" x="${W / 2}" y="${y + S / 2}">${COLOR_NAMES[color]}ゴール</text>`;
    };
    out += goalOf(true) + goalOf(false);
    out += `<path class="wall" d="M${low * S} 0H0V${H}H${low * S}V${H + S}H${high * S}V${H}H${W}V0H${high * S}V${-S}H${low * S}Z"/>`;
    return out;
}

export function boardSvg({ view, active = false, hint = null, fresh = false, flip = false, plain = false }) {
    const { state, legal = [] } = view;
    const { w, h } = fieldOf(state.board);
    const at = placer(state.board, flip);
    let body = ground(state.board, flip);
    state.lines.forEach(([a, b, color], i) => {
        const last = !plain && i === state.lines.length - 1;
        body += segment(at(a), at(b), color, last ? (fresh ? ' last fresh-line' : ' last') : '');
    });
    body += ballShape(...at(state.ball));
    if (active) {
        for (const { to } of legal) {
            const [x, y] = at(to);
            const again = bounces(state, to);
            const goal = fieldOf(state.board).goal[to];
            const notes = `${directionName(state.board, state.ball, to, flip)}へ引く${goal ? '（ゴール）' : again ? '（続けて引ける）' : ''}`;
            const rec = hint?.to === to ? ' recommended' : '';
            body += `<g class="cell${rec}" data-act="cell" data-pt="${to}" role="button" aria-label="${notes}"><circle class="hit" cx="${x}" cy="${y}" r="49"/><circle class="target" cx="${x}" cy="${y}" r="24"/>${again ? `<circle class="inner" cx="${x}" cy="${y}" r="9"/>` : ''}</g>`;
        }
    }
    return `<svg class="grid" viewBox="-30 ${-S - 12} ${w * S + 60} ${(h + 2) * S + 24}" role="group" aria-label="盤">${body}</svg>`;
}

export const render = ({ board, ...options }) => {
    const { w, h } = fieldOf(options.view.state.board);
    board.style.setProperty('--ratio', ((w + 0.6) / (h + 2.24)).toFixed(3));
    board.innerHTML = boardSvg(options);
};

// 見本の局面：点の番号の代わりに、向きの列で線を引く
function sample(board, moves) {
    let state = createState(board);
    const field = fieldOf(board);
    for (const [dx, dy] of moves) state = step(state, { to: field.at(field.xOf(state.ball) + dx, field.yOf(state.ball) + dy) }).state;
    return state;
}

export function titleArt() {
    const state = sample('small', [[1, -1], [0, -1], [-1, 0], [-1, -1], [1, -1], [0, 1], [1, -1]]);
    return boardSvg({ view: { state, legal: [] }, plain: true });
}

function picture(moves, caption, active = false) {
    const state = sample('small', moves);
    const legal = active ? fieldOf('small').next[state.ball].filter(n => !state.lines.some(([a, b]) => (a === state.ball && b === n.to) || (b === state.ball && a === n.to))).map(n => ({ type: 'line', to: n.to })) : [];
    return `<figure class="pic">${still(boardSvg({ view: { state, legal }, active, plain: true }))}<figcaption>${caption}</figcaption></figure>`;
}

export function helpHtml() {
    return `<h3 data-tab="目的">目的</h3>
        <p>ボールを<b>相手側のゴール</b>へ入れたら勝ちです。<b>線を引く番の人が引けなくなったら、その人の負け</b>です。終わったあとは、‹ › で1手ずつ見返せます。</p>
        <h3 data-tab="引く">線を引く</h3>
        <p>手番では、ボールから隣の点へ（8方向）線を1本引きます。引いた線と、太い壁の線は通れません。</p>
        <h3 data-tab="続ける">続けて引く</h3>
        <p>着いた点に<b>前から線があるか、壁の上</b>なら、同じ人がもう1本引きます（二重の丸が目印）。まっさらな点に着いたら、相手の番です。</p>
        ${picture([[1, -1], [0, 1], [-1, 0]], '前に通った点に戻ったので、続けて引ける', true)}`;
}

// 遊び方の図の中の丸は、押せる部品にしない
function still(svg) {
    return svg.replace(/ (?:data-[a-z]+|role="button"|aria-pressed|aria-label)(?:="[^"]*")?(?=[ >])/g, '');
}
