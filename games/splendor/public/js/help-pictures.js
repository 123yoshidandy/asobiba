/**
 * 遊び方の図：盤面と同じ部品（宝石のチップ・発展カード・カードの裏・貴族のタイル）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：goal / take2 / reserve / gold / bonus / noble / limit
 */

import { CARDS, NOBLES, COLORS, WIN_POINTS, TOKEN_LIMIT, RESERVE_LIMIT } from './game.js';
import { tokenChip, cardHtml, cardBackHtml, nobleHtml } from './art.js';
import { COLOR_NAMES } from './cards.js';

// 同じ色を2個取れるのは、その色が残り何個以上のときか（game.js の take と同じ）
const TAKE_TWO_MIN = 4;

// 条件に合うカードを1枚探す（cost は 'w3' のような略号で、そのコストのカード）
const LETTERS = { w: 'white', u: 'blue', g: 'green', r: 'red', k: 'black' };
function findCard(level, bonus, points, cost = null) {
    const want = cost ? Object.fromEntries([...cost.matchAll(/([wugrk])(\d)/g)].map(([, l, n]) => [LETTERS[l], Number(n)])) : null;
    return CARDS.find(c => c.level === level && c.bonus === bonus && c.points === points
        && (!want || COLORS.every(color => c.cost[color] === (want[color] ?? 0))));
}
const card = (found, cls = '') => cardHtml(found.id, { cls: `pic-card ${cls}` });

// 持っているカード（ボーナス）を、小さな札を重ねて n 枚で見せる
const owned = (color, n) => `<span class="pic-owned">${cardHtml(findCard(1, color, 0, null).id, { cls: 'pic-mini' })}<b>×${n}</b></span>`;

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';
const OK = '<span class="pic-mark ok" aria-label="できる">○</span>';

const SCENES = {
    // 勝ち方：カードの点と貴族の点で15点
    goal: () => {
        const cards = [findCard(3, 'blue', 5, 'w7u3'), findCard(3, 'red', 4, 'g7'), findCard(2, 'green', 3, 'g6')];
        const noble = NOBLES[0];
        const total = cards.reduce((sum, c) => sum + c.points, 0) + noble.points;
        return `<div class="pic">${panel(`${cards.map(c => card(c)).join('')}${plus}${nobleHtml(noble.id, { cls: 'pic-noble' })}`)}${caption([
            `${cards.map(c => c.points).join(' + ')} + 貴族${noble.points}`,
            `= <b>${total}点</b>`,
            `${WIN_POINTS}点で、その巡の終わりまで`
        ])}</div>`;
    },

    // 同じ色2個：残りが4個以上の色だけ
    take2: () => `<div class="pic">${panel(`${labeled(`<span class="pic-row">${tokenChip('green', TAKE_TWO_MIN)}${OK}</span>`, '残り' + TAKE_TWO_MIN)}${labeled(`<span class="pic-row">${tokenChip('red', TAKE_TWO_MIN - 1)}${NG}</span>`, '残り' + (TAKE_TWO_MIN - 1))}`)}${caption([
        `${COLOR_NAMES.green}は${TAKE_TWO_MIN}個ある → 2個取れる`,
        `${COLOR_NAMES.red}は${TAKE_TWO_MIN - 1}個 → 2個は取れない`
    ])}</div>`,

    // 予約：カードを手元に置き、黄金を1個。3枚まで
    reserve: () => `<div class="pic">${panel(`${[card(findCard(1, 'white', 1, 'g4')), card(findCard(2, 'blue', 2, 'u5')), cardBackHtml(3, { cls: 'pic-card' })].slice(0, RESERVE_LIMIT).join('')}<span class="pic-slot">${NG}</span>`, `予約は${RESERVE_LIMIT}枚まで`)}${caption([
        `予約すると${tokenChip('gold', null, 'pic-inline')}黄金を1個もらう`,
        `${RESERVE_LIMIT + 1}枚目は予約できない`
    ])}</div>`,

    // 黄金は足りない色の代わり
    gold: () => {
        const target = findCard(1, 'red', 0, 'w3');
        return `<div class="pic">${panel(`${card(target)}${arrow}${labeled(`<span class="pic-row">${tokenChip('white')}${tokenChip('white')}${tokenChip('gold')}</span>`, '払う')}`)}${caption([
            `${COLOR_NAMES.white}3のカード`,
            `${COLOR_NAMES.white}2個 + 黄金1個で買える`
        ])}</div>`;
    },

    // ボーナスの割引：青のカード2枚で、青のコストが2つ安い
    bonus: () => {
        const target = findCard(1, 'black', 1, 'u4');
        return `<div class="pic">${panel(`${labeled(owned('blue', 2), '持っている')}${plus}${card(target)}${arrow}${labeled(`<span class="pic-row">${tokenChip('blue')}${tokenChip('blue')}</span>`, '払う')}`)}${caption([
            `${COLOR_NAMES.blue}4 が ${COLOR_NAMES.blue}2 に`,
            'ボーナスはずっと使える'
        ])}</div>`;
    },

    // 貴族：ボーナスの数が条件を満たすと3点
    noble: () => {
        const noble = NOBLES.find(n => COLORS.filter(c => n.req[c] > 0).length === 3);
        const need = COLORS.filter(c => noble.req[c] > 0);
        return `<div class="pic">${panel(`<span class="pic-row">${need.map(c => owned(c, noble.req[c])).join('')}</span>${arrow}${nobleHtml(noble.id, { cls: 'pic-noble' })}`)}${caption([
            `ボーナスが${need.map(c => `${COLOR_NAMES[c]}${noble.req[c]}`).join('・')}`,
            `→ 貴族が訪れて <b>${noble.points}点</b>`
        ])}</div>`;
    },

    // 宝石は10個まで：超えた分を返す
    limit: () => {
        const held = { white: 2, blue: 2, green: 2, red: 2, black: 2, gold: 1 };
        const total = Object.values(held).reduce((a, b) => a + b, 0);
        return `<div class="pic">${panel(`<span class="pic-row">${Object.entries(held).map(([c, n]) => tokenChip(c, n)).join('')}</span>`, `合わせて${total}個`)}${caption([
            `${TOKEN_LIMIT}個を超えた`,
            `→ ${total - TOKEN_LIMIT}個を選んで返す`
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
