/**
 * 遊び方の図：画面と同じ部品（場所のタイル・商人・助手・家族の駒・品物・リラ）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：move / assistant / pay / warehouse / market / family
 */

import { goodIcon, coinIcon, cardIcon, merchantToken, assistantToken, familyToken, PLAYER_COLORS } from './art.js';
import { PLACES, GOODS, LAYOUTS, BASE_CAPACITY, SMALL_PAY, SMALL_DEMANDS, POLICE } from './data.js';

const ME = PLAYER_COLORS[0];
const OTHER = PLAYER_COLORS[1];
const START_STACK = 4; // game.js の最初の助手の数（商人と一緒にいる4人）

// 場所のタイル（ui.js の renderBoard と同じ形。押せないように button を div にする）
const tile = (place, { toks = '', info = '', badge = '', cls = '' } = {}) => `<div class="tile p${place} ${cls}">
    <span class="t-head"><span class="t-no">${place}</span><span class="t-name">${PLACES[place].short}</span></span>
    ${info ? `<span class="t-info">${info}</span>` : ''}
    <span class="t-toks">${toks}</span>${badge}</div>`;
const me = (stack) => merchantToken(ME, stack, 'tok merchant you');
const other = (stack) => merchantToken(OTHER, stack);

// 手押し車の1色（ui.js の cart-cell と同じ形）
const cartCell = (good, n, cap) => `<span class="cart-cell">${goodIcon(good, 'ic')}<b>${n}</b><small>/${cap}</small></span>`;

const panel = (body, cls = '') => `<div class="pic-panel ${cls}" aria-hidden="true">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const lira = (n) => `<span class="pic-lira">${coinIcon('ic')}<b>${n}</b></span>`;

const SCENES = {
    // 動き方：縦横は1マス、斜めは2マス
    move: () => {
        const grid = LAYOUTS.short.slice(0, 3).concat(LAYOUTS.short.slice(4, 7), LAYOUTS.short.slice(8, 11));
        const steps = [2, 1, 2, 1, 0, 1, 2, 1, 2];
        return `<div class="pic">
            ${panel(`<div class="pic-grid">${grid.map((place, i) => tile(place, {
                toks: i === 4 ? me(START_STACK) : '',
                badge: i === 4 ? '' : `<span class="pic-steps">${steps[i]}</span>`,
                cls: i === 4 ? 'mine' : ''
            })).join('')}</div>`)}
            ${caption(['数字が歩数', '縦横は1マス、斜めは2マス', 'まっすぐ2マス先へも行ける'])}
        </div>`;
    },

    // 助手を1人置いて行動する（自分の助手がいれば連れ戻す）
    assistant: () => `<div class="pic">
        ${panel(`${tile(2, { toks: me(START_STACK) })}${arrow}${tile(3, { toks: `${me(START_STACK - 1)}${assistantToken(ME)}`, cls: 'mine' })}`)}
        ${caption(['商人の数字は、連れている助手', '1人置いて、ここで行動する'])}
    </div>`,

    // ほかの商人がいれば、1人に2リラ
    pay: () => `<div class="pic">
        ${panel(`${tile(16, { toks: `${other(3)}${me(3)}`, cls: 'mine' })}<span class="pic-labeled">${lira('−2')}<span class="pic-note">相手へ</span></span>`)}
        ${caption(['ほかの商人が1人 → 2リラ払う', '噴水では払わない'])}
    </div>`,

    // 倉庫：その品物を手押し車いっぱいまで
    warehouse: () => `<div class="pic pic-stack">
        ${panel(`${tile(2, { info: `${goodIcon('red', 'ic')}<small>max</small>`, toks: me(START_STACK - 1) })}<span class="pic-cart">${cartCell('red', 0, BASE_CAPACITY)}${arrow}${cartCell('red', BASE_CAPACITY, BASE_CAPACITY)}</span>`)}
        ${caption([`布の倉庫で、布が手押し車の上限（はじめ${BASE_CAPACITY}つ）まで`])}
    </div>`,

    // 市場：需要の品物を売る。売った数で売り上げが増える
    market: () => {
        const demand = SMALL_DEMANDS[0];
        const icons = GOODS.flatMap(g => Array(demand[g]).fill(goodIcon(g, 'ic xs'))).join('');
        return `<div class="pic pic-stack">
            ${panel(`${tile(11, { info: `<span class="demand">${icons}</span>` })}<div class="pic-pay">${SMALL_PAY.slice(1).map((pay, i) => `<span class="pic-labeled"><b>${i + 1}個</b>${lira(pay)}</span>`).join('')}</div>`)}
            ${caption(['小市場：タイルの品物と同じものを売る（売った数で上の額）'])}
        </div>`;
    },

    // 出会い：ほかの人の家族がいれば、警察署へ送ってもらう
    family: () => `<div class="pic">
        ${panel(`${tile(9, { toks: `${me(2)}${familyToken(OTHER)}`, cls: 'mine' })}${arrow}${tile(POLICE, { toks: familyToken(OTHER) })}`)}
        ${caption([`家族を警察署へ → ${lira(3)}か${cardIcon('ic pic-inline')}1枚`])}
    </div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
}
