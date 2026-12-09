/**
 * 遊び方の図：画面と同じ部品（役割の札・農園のタイル・建物・船・商館・品の樽）で、小さな場面を描く
 * help.js の文字列の中に ${pic('craft')} のように入れる（docs/help-pictures.md）
 *   場面：round / build / craft / trade / ship / keep
 */

import { GOOD_COLORS, TILE_SHORT, roleIcon, barrel, coin, vpIcon, colonistIcon } from './art.js';
import { GOOD_NAMES, GOOD_PRICE, SETUP, buildingOf } from './data.js';

// main.js の tileHtml と同じ（main.js は読み込むと画面を作り始めるので、ここに写す。押せないので span）
const tile = (type, occupied = true) => `<span class="tile t-${type} ${occupied ? 'occ' : ''}" style="--g:${GOOD_COLORS[type]}"><span class="tile-name">${TILE_SHORT[type]}</span>${occupied ? colonistIcon('on') : ''}</span>`;

// main.js の cityHtml の建物1つと同じ
function building(key, colonists) {
    const b = buildingOf(key);
    const dots = Array.from({ length: b.capacity }, (_, k) => `<i class="${k < colonists ? 'on' : ''}"></i>`).join('');
    return `<span class="bld k-${b.kind}" style="--g:${b.good ? GOOD_COLORS[b.good] : 'transparent'}"><span class="bld-name">${b.name}</span><span class="bld-dots">${dots}</span></span>`;
}

// main.js の renderBoard の船と商館と同じ
const ship = (no, size, good, count) => `<span class="ship"><span class="ship-no">${no}</span>${Array.from({ length: size }, (_, k) => `<i class="${k < count ? 'full' : ''}" style="--g:${good ? GOOD_COLORS[good] : 'transparent'}"></i>`).join('')}</span>`;
const tradingHouse = (goods) => `<span class="house">${Array.from({ length: 4 }, (_, i) => (goods[i] ? barrel(goods[i], 15) : '<i class="slot"></i>')).join('')}</span>`;
const roleChip = (key, { taken = false, money = 0 } = {}) => `<span class="role-chip ${taken ? 'taken' : ''}">${roleIcon(key)}${money ? `<b>${money}</b>` : ''}</span>`;

const panel = (body, note = '', cls = '') => `<div class="pic-panel ${cls}">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';
const OK = '<span class="pic-mark ok" aria-label="できる">○</span>';
const barrels = (good, n) => Array.from({ length: n }, () => barrel(good, 18)).join('');

const SCENES = {
    // ラウンドの終わり：選ばれなかった役割に1ドゥブロン
    round: () => {
        const roles = SETUP[3].roles;
        const taken = ['settler', 'builder', 'captain'];
        return `<div class="pic">${panel(`<span class="pic-row">${roles.map(key => roleChip(key, { taken: taken.includes(key), money: taken.includes(key) ? 0 : 1 })).join('')}</span>`, '薄い札：選ばれた役割', 'pic-sea')}${caption([
            `残った役割に${coin}1ずつ載る`,
            '次に選んだ人がもらえる'
        ])}</div>`;
    },

    // 建築家：選んだ人は1安い。入植者のいる石切り場1つにつき1安い（建物の列の数まで）
    build: () => {
        const b = buildingOf('tobaccoStorage');
        const quarries = 2;
        const price = Math.max(0, b.cost - 1 - Math.min(quarries, b.column));
        return `<div class="pic">${panel(`${labeled(building(b.key, 0), `費用${b.cost}`)}<span class="pic-row pic-tight">${tile('quarry')}${tile('quarry')}</span>`)}${caption([
            `${b.cost} − 選んだ人1 − 石切り場${quarries}`,
            `= ${coin}<b>${price}</b>で建つ`
        ])}</div>`;
    },

    // 監督：農園と生産の建物の入植者の少ない方の数だけ作る（とうもろこしは建物なし）
    craft: () => `<div class="pic">${panel(`<div class="pic-col"><span class="pic-row pic-tight">${tile('corn')}${tile('indigo')}${tile('indigo')}</span>${building('smallIndigoPlant', 1)}</div>${arrow}<span class="pic-row pic-tight">${barrel('corn', 20)}${barrel('indigo', 20)}</span>`)}${caption([
        `${GOOD_NAMES.corn}：農園1つで1つ`,
        `${GOOD_NAMES.indigo}：農園2・建物1 → 少ない方の<b>1つ</b>`
    ])}</div>`,

    // 商人：商館に同じ品は売れない
    trade: () => `<div class="pic">${panel(`${labeled(tradingHouse(['indigo', 'sugar']), '商館')}${labeled(`<span class="pic-row">${barrel('sugar', 20)}${NG}</span>`, '同じ品')}${labeled(`<span class="pic-row">${barrel('tobacco', 20)}${OK}</span>`, `${coin}${GOOD_PRICE.tobacco}`)}`, '', 'pic-sea')}${caption([
        `${GOOD_NAMES.sugar}はもう商館にあるので売れない`,
        `${GOOD_NAMES.tobacco}なら${coin}${GOOD_PRICE.tobacco}（選んだ人は+1）`
    ])}</div>`,

    // 船長：同じ品は同じ船に。1つ積むごとに1点
    ship: () => `<div class="pic">${panel(`<div class="pic-col">${ship(1, 4, 'corn', 2)}${ship(2, 5, 'sugar', 1)}${ship(3, 6, null, 0)}</div>${arrow}${labeled(barrels('corn', 2), `${vpIcon}2点`)}`, '', 'pic-sea')}${caption([
        `${GOOD_NAMES.corn}は、${GOOD_NAMES.corn}の載った船1へ`,
        '空いた2つに積んで、1つ1点'
    ])}</div>`,

    // 船長の終わり：品は1つだけ残して腐る
    keep: () => `<div class="pic">${panel(`<span class="pic-row pic-tight">${barrels('corn', 3)}${barrels('coffee', 2)}</span>${arrow}<span class="pic-row pic-tight">${barrel('coffee', 18)}<span class="pic-rot">${barrels('corn', 3)}${barrel('coffee', 18)}</span></span>`)}${caption([
        '残せるのは品1つ（倉庫があればその分も）',
        'ほかは腐って戻る'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
