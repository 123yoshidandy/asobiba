/**
 * 遊び方の図：盤面と同じ部品（建物タイル・お金のカード・通貨の印）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：take / buy / walls / reach / score / wall
 */

import { tileHtml, moneyHtml, coinHtml } from './art.js';
import { TILES, TYPE_NAMES, CURRENCY_NAMES, SCORING, FOUNTAIN, TAKE_LIMIT, rankPoints } from './game.js';
import { keyOf, longestWall } from './layout.js';

// 種類・値段・城壁（'NESW' の文字）で建物タイルを探す
const WALL_SIDES = ['n', 'e', 's', 'w'];
const find = (type, cost, walls = '') => TILES.find(t => t.type === type && t.cost === cost
    && WALL_SIDES.every(d => t.walls[d] === walls.toLowerCase().includes(d))).id;

const tile = (id, cost = false) => tileHtml(id, { cost });
const money = (currency, value, selected = false) => `<span class="mcard${selected ? ' selected' : ''}">${moneyHtml({ currency, value })}</span>`;
// 部品を載せる板（note があれば、板の下に小さな注記）
const panel = (body, note = '', cls = '') => {
    const board = `<div class="pic-panel ${cls}">${body}</div>`;
    return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board;
};
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok" aria-label="置ける">○</span>';
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';

// 格子（cells：{ 'x,y': タイル }。空きは何も描かない）
function grid(cells, cols, rows, { x0 = 0, y0 = 0 } = {}) {
    const out = [];
    for (let y = y0; y < y0 + rows; y++) {
        for (let x = x0; x < x0 + cols; x++) {
            const id = cells[keyOf(x, y)];
            out.push(`<span class="pic-cell">${id === undefined ? '' : tile(id)}</span>`);
        }
    }
    return `<div class="pic-grid" style="--cols:${cols}">${out.join('')}</div>`;
}

// 置き方の1行：タイルを横に並べ、○か✕を添える
const row = (ids, mark, text) => `<div class="pic-line">${panel(`<span class="pic-tiles">${ids.map(id => tile(id)).join('')}</span>`)}${mark}<span>${text}</span></div>`;

const SCENES = {
    // お金を取る：1枚なら何でも、何枚かなら合計 TAKE_LIMIT まで
    take: () => `<div class="pic">${panel(`${money('yellow', 3, true)}${money('green', 2, true)}${money('blue', 7)}${money('orange', 4)}`, 'お金の市場')}
        ${caption([`1枚なら、どれでも（${CURRENCY_NAMES.blue}の7も）`, `何枚かなら合計${TAKE_LIMIT}まで`, `3 + 2 = <b>${3 + 2}</b> ${OK}`])}</div>`,

    // 建物を買う：その場所の通貨で払う。ちょうどならもう一度
    buy: () => {
        const id = find('garden', 7, 'NSW');
        const slot = `<div class="pic-slot">${tile(id, true)}<span class="pic-slot-foot">${coinHtml('blue')}</span></div>`;
        return `<div class="pic">${panel(`${slot}${arrow}${money('blue', 3)}${money('blue', 4)}`, `${CURRENCY_NAMES.blue}の場所の${TYPE_NAMES.garden}（値段7）`)}
            ${caption([`${CURRENCY_NAMES.blue} 3 + 4 = 7 は<b>ちょうど</b>`, '→ もう一度行動できる', `${CURRENCY_NAMES.blue} 9 で払うと、2多く払う（おつりなし）`])}</div>`;
    },

    // 接する辺：両方に城壁があるか、両方にない
    walls: () => `<div class="pic pic-stack">
        ${row([find('pavilion', 7, 'E'), find('seraglio', 7, 'W')], OK, '両方に城壁')}
        ${row([find('pavilion', 8), find('seraglio', 9)], OK, '両方に城壁なし')}
        ${row([find('pavilion', 7, 'E'), find('seraglio', 9)], NG, '片方だけ城壁')}</div>`,

    // 噴水から城壁を越えずに歩いて行ける／辺で接する
    reach: () => `<div class="pic pic-stack">
        ${row([FOUNTAIN, find('pavilion', 7, 'E'), find('seraglio', 7, 'W')], NG, '城壁を越えないと<br>噴水から行けない')}
        <div class="pic-line">${panel(grid({ [keyOf(0, 0)]: FOUNTAIN, [keyOf(1, 1)]: find('seraglio', 9) }, 2, 2))}${NG}<span>角だけで接する</span></div></div>`,

    // 得点：回ごとに、点をもらえる順位が増える（塔の例）
    score: () => {
        const cells = SCORING.map((table, round) => `<div class="pic-round"><span class="pic-note">${round + 1}回目</span>${table.tower.map((p, i) => `<span>${i + 1}位 <b>${p}</b></span>`).join('')}</div>`).join('');
        return `<div class="pic">${panel(`${tile(find('tower', 11))}<span class="pic-rounds">${cells}</span>`, `${TYPE_NAMES.tower}の点`, 'pic-col')}
            ${caption([`${TYPE_NAMES.tower}が多い順に点`, `2回目に2人が同じ枚数の1位なら（${SCORING[1].tower.join(' + ')}）÷ 2 = <b>${rankPoints([{ id: 0, count: 3 }, { id: 1, count: 3 }], SCORING[1].tower).get(0)}</b>点ずつ`])}</div>`;
    },

    // 最も長い城壁：外側につながった城壁の区画を数える
    wall: () => {
        const layout = {
            [keyOf(-1, 0)]: find('pavilion', 5, 'NW'), [keyOf(0, 0)]: FOUNTAIN, [keyOf(1, 0)]: find('seraglio', 4, 'NE'),
            [keyOf(-1, 1)]: find('pavilion', 3, 'SW'), [keyOf(0, 1)]: find('seraglio', 8, 'S'), [keyOf(1, 1)]: find('pavilion', 4, 'ES')
        };
        const length = longestWall(layout);
        return `<div class="pic">${panel(grid(layout, 3, 2, { x0: -1 }))}
            ${caption(['外側の城壁が、噴水の上で切れている', `つながった城壁 ${length}区画 → <b>${length}点</b>`])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
