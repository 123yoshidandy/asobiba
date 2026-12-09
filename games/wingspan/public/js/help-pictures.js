/**
 * 遊び方の図：盤と同じ部品（生息地の列・場の鳥・手札のカード・餌箱のサイコロ・餌の図柄）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く。ui.js の初期化で renderHelpPictures(root) を1回呼ぶ
 *   場面：play / pay / food / amount / lay / brown / goal
 */

import { foodIcon, habitatIcon, eggIcon, dieFace, cardHtml, slotHtml } from './art.js';
import { HABITAT_NAMES, FOOD_NAMES, ACTION_AMOUNTS, BONUS_COLUMNS, EGG_COST, ROW_SIZE, GOAL_POINTS, birdOf } from './birds.js';

// ui.js の ACTION_WORD・BONUS_WORD と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const ACTION_WORD = { forest: '餌', grassland: '卵', wetland: '札' };
const BONUS_WORD = { forest: 'カード1枚 → 餌', grassland: '餌1つ → 卵', wetland: '卵1個 → カード' };

// 画面の部品はボタンなので、図の中では押せない div にする
const still = (html) => html.trim().replace(/^<button type="button"/, '<div').replace(/<\/button>$/, '</div>');
const card = (id, cls = '') => still(cardHtml(id, { cls }));
const bird = (id, eggs = 0, { cls = '', pending = 0 } = {}) => still(slotHtml({ bird: id, eggs, cache: {}, tucked: 0 }, { cls, pending }));

// ui.js の renderBoard の1列と同じ形（birds：場の鳥の HTML、extra：列のクラス）
function habitatRow(h, birds, { extra = '', order = false } = {}) {
    const column = birds.length;
    const amount = ACTION_AMOUNTS[h][column];
    const bonus = BONUS_COLUMNS.includes(column);
    const slots = Array.from({ length: ROW_SIZE }, (_, i) => {
        if (birds[i]) return order ? `<div class="pic-slot">${birds[i]}<span class="pic-order">${column - i}</span></div>` : birds[i];
        const cost = EGG_COST[i];
        return `<span class="slot empty ${i === column ? 'next' : ''}">${i === column && cost ? `<span class="egg-cost">${eggIcon('ic tiny')}${cost}</span>` : ''}</span>`;
    }).join('');
    return `<div class="row hab-${h} ${extra}"><div class="act">${habitatIcon(h, 'ic act-ic')}<span class="act-name">${HABITAT_NAMES[h]}</span><span class="act-amount">${ACTION_WORD[h]}${amount}${bonus ? '<i class="plus">+</i>' : ''}</span></div><div class="slots">${slots}</div></div>`;
}

const token = (f, n) => `<span class="token">${foodIcon(f)}${n !== undefined ? `<b>${n}</b>` : ''}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const panel = (body, note = '') => { const board = `<div class="pic-panel">${body}</div>`; return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board; };
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// 例の鳥
const FOREST = ['tufted_titmouse', 'red_bellied_woodpecker', 'blue_gray_gnatcatcher'];
const PLAY = 'blue_jay';

const SCENES = {
    // 鳥を出す：左から置く。餌を払い、2羽目からは卵も払う
    play: () => {
        const b = birdOf(PLAY);
        const have = FOREST.slice(0, 2);
        return row(`${panel(card(PLAY, 'pic-hand'))}${arrow}${caption([
            `手札の${b.name}を森林へ`,
            `${b.cost.items.map(f => foodIcon(f)).join('')} ${b.cost.items.map(f => FOOD_NAMES[f]).join('と')}を払い、空いた左端へ`
        ])}<div class="pic-break"></div>${panel(habitatRow('forest', have.map(id => bird(id, 1))), `${have.length + 1}羽目は卵${EGG_COST[have.length]}個も払う`)}`);
    },

    // 餌は、どれでも2つで好きな1つの代わり
    pay: () => row(`${panel(`${token('seed')}${token('seed')}${arrow}${token('fruit')}`)}${caption([
        `${FOOD_NAMES.seed}2つを、${FOOD_NAMES.fruit}1つの代わりに払える`
    ])}`),

    // 森林：餌箱のサイコロから取る
    food: () => {
        const faces = ['seed', 'fruit', 'invseed', 'fish', 'seed'];
        const dice = faces.map((f, i) => `<span class="die${i === 1 ? ' pic-pick' : ''}">${dieFace(f)}</span>`).join('');
        return row(`${panel(`<div class="pic-feeder">${dice}</div>`, '餌箱')}${caption([
            `${FOOD_NAMES.fruit}のサイコロを取る（金の枠）`,
            '虫と種の面は、どちらか1つ'
        ])}`);
    },

    // 列の鳥が多いほど量が増える。2・4・6番目の位置はボーナスの交換
    amount: () => {
        const have = FOREST.slice(0, 1);
        const column = have.length;
        return row(`${panel(habitatRow('forest', have.map(id => bird(id, 0))))}${caption([
            `鳥${column}羽：餌${ACTION_AMOUNTS.forest[column]}つ。「+」は${BONUS_WORD.forest}の交換`,
            `鳥0羽なら ${ACTION_AMOUNTS.forest[0]}つ、${ROW_SIZE}羽なら ${ACTION_AMOUNTS.forest[ROW_SIZE]}つ`
        ])}`, 'pic-col');
    },

    // 草原：卵を産む。鳥ごとに上限がある
    lay: () => {
        const list = ['inca_dove', 'grasshopper_sparrow'];
        const [a, b] = list.map(birdOf);
        return row(`${panel(`<div class="pic-birds">${bird(a.id, 1, { pending: 2 })}${bird(b.id, b.eggs, { cls: 'pic-full' })}</div>`)}${caption([
            `${a.name}：あと${a.eggs - 1}個まで（金の卵が今回）`,
            `${b.name}：${b.eggs}個で満杯`
        ])}`);
    },

    // 茶色の能力：行動のあと、その列の鳥を右から順に
    brown: () => row(`${panel(habitatRow('forest', FOREST.map(id => bird(id, 0)), { order: true }), '数字の順に使う')}${caption([
        '餌を取ったあと、右の鳥から順に',
        '白い能力は、出したときに1回だけ'
    ])}`, 'pic-col'),

    // ラウンドの目標：1〜3位の点（ラウンドごとに上がる）
    goal: () => row(`<table class="pic-goal"><tr><th></th><th>1位</th><th>2位</th><th>3位</th></tr>${GOAL_POINTS.map((pts, i) => `<tr><th>第${i + 1}R</th>${pts.map(p => `<td>${p}点</td>`).join('')}</tr>`).join('')}</table>${caption([
        '同じ数なら、その順位の点を分け合う（切り捨て）'
    ])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
