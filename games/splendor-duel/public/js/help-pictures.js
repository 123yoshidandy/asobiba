/**
 * 遊び方の図：盤面と同じ部品（盤のマス・トークン・宝石のカード・王族のカード・特権の巻物）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md。splendor の help-pictures.js と同じ形）
 *   場面：win / take / privilege / buy / royal / limit
 */

import { CARDS, COLORS, PEARL, GOLD, WIN_POINTS, WIN_CROWNS, WIN_COLOR_POINTS, ROYAL_CROWNS, ROYALS, TOKEN_LIMIT, COLOR_NAMES } from './game.js';
import { tokenChip, cardHtml, royalHtml, lineIcon, scrollIcon } from './art.js';

// 条件に合うカードを1枚探す
const findCard = (test) => CARDS.find(test);
const card = (found, cls = '') => cardHtml(found.id, { cls: `pic-card ${cls}` });

// 持っているカード（ボーナス）を、小さな札に枚数を添えて見せる
const owned = (color, n) => `<span class="pic-owned">${cardHtml(findCard(c => c.level === 1 && c.color === color && c.points === 0 && !c.crowns && !c.ability).id, { cls: 'pic-mini' })}${n ? `<b>×${n}</b>` : ''}</span>`;

// 盤の一部（3×3）。cells：9マスの中身（null は空き）、picked：選んだマスの番号
const miniBoard = (cells, picked = []) => `<div class="board pic-board">${cells.map((token, i) =>
    `<span class="cell${token ? ' filled' : ''}${picked.includes(i) ? ' selected' : ''}">${token ? tokenChip(token) : ''}</span>`).join('')}</div>`;

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';
const OK = '<span class="pic-mark ok" aria-label="できる">○</span>';

const SCENES = {
    // 勝ち方：3つのどれか
    win: () => `<div class="pic">${panel(`${labeled(`<span class="pic-big">${WIN_POINTS}</span>`, '点')}
        ${labeled(`<span class="pic-row"><span class="pic-crown">${lineIcon('crown')}</span><b class="pic-big">${WIN_CROWNS}</b></span>`, '王冠')}
        ${labeled(`<span class="pic-row">${owned('red', '')}<b class="pic-big">${WIN_COLOR_POINTS}</b></span>`, '同じ色で点')}`)}${caption([
        'どれか1つに達したら、手番の終わりに勝ち'
    ])}</div>`,

    // トークンを取る：すき間なく並んだ1〜3個。すき間や黄金は✕
    take: () => {
        const ok = miniBoard(['red', 'black', 'blue', 'white', PEARL, 'green', 'green', 'blue', 'red'], [2, 4, 6]);
        const ng = miniBoard(['red', null, 'red', 'blue', GOLD, 'white', 'black', 'green', PEARL], [0, 2]);
        return `<div class="pic">${panel(`${labeled(`<span class="pic-row">${ok}${OK}</span>`, '斜めに3個')}${labeled(`<span class="pic-row">${ng}${NG}</span>`, 'すき間がある')}`)}${caption([
            '縦・横・斜めに、すき間なく並んだ1〜3個',
            `${tokenChip(GOLD, null, 'pic-inline')}黄金はこの方法では取れない`
        ])}</div>`;
    },

    // 同じ色3個かパール2個を取ると、相手が特権を1枚得る
    privilege: () => `<div class="pic">${panel(`<div class="pic-col">${labeled(`<span class="pic-row">${tokenChip('red')}${tokenChip('red')}${tokenChip('red')}</span>`, '同じ色3個')}
        ${labeled(`<span class="pic-row">${tokenChip(PEARL)}${tokenChip(PEARL)}</span>`, 'パール2個')}</div>${arrow}${labeled(scrollIcon('pic-scroll'), '相手へ')}`)}${caption([
        'こう取ったら、相手が特権の巻物を1枚得る'
    ])}</div>`,

    // 買う：ボーナスの分だけ安い。パールは安くならない
    buy: () => {
        const target = findCard(c => c.level === 1 && c.color === 'white' && c.ability === 'turn');
        const discount = 'blue';
        const n = target.cost[discount];
        const pay = [...COLORS.filter(c => c !== discount).flatMap(c => Array(target.cost[c]).fill(c)), ...Array(target.cost[PEARL]).fill(PEARL)];
        return `<div class="pic">${panel(`${labeled(owned(discount, n), '持っている')}${plus}${card(target)}${arrow}${labeled(`<span class="pic-row">${pay.map(c => tokenChip(c)).join('')}</span>`, '払う')}`)}${caption([
            `${COLOR_NAMES[discount]}${n}はボーナスで0に`,
            'パールは安くならない'
        ])}</div>`;
    },

    // 王冠が3個・6個で、王族のカードを1枚
    royal: () => {
        const one = findCard(c => c.level === 1 && c.crowns === 1);
        const two = findCard(c => c.level === 3 && c.crowns === 2);
        return `<div class="pic">${panel(`${card(one)}${plus}${card(two)}${arrow}${royalHtml(ROYALS[0].id, { cls: 'pic-royal' })}`)}${caption([
            `王冠 ${one.crowns} + ${two.crowns} = <b>${one.crowns + two.crowns}個</b>`,
            `→ 王族を1枚（${ROYAL_CROWNS.join('個目・')}個目で）`
        ])}</div>`;
    },

    // トークンは10個まで：超えた分を袋に返す
    limit: () => {
        const held = { white: 2, blue: 2, green: 2, red: 2, black: 1, pearl: 1, gold: 1 };
        const total = Object.values(held).reduce((a, b) => a + b, 0);
        return `<div class="pic">${panel(`<span class="pic-row">${Object.entries(held).map(([c, n]) => tokenChip(c, n)).join('')}</span>`, `合わせて${total}個`)}${caption([
            `${TOKEN_LIMIT}個を超えた → ${total - TOKEN_LIMIT}個を選んで袋に返す`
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
