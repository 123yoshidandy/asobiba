/**
 * 遊び方の図：本物の地図（renderMap）を viewBox で切り取った図と、画面と同じ品・お金・手札のカードで、小さな場面を描く
 * help.js の文字列の中に ${pic('architect')} のように直接書く（docs/help-pictures.md）
 *   場面：architect / build / prefect / mercator / store / score
 */

import { renderMap } from './map-view.js';
import { goodIcon, GOD_COLORS, PLAYER_COLORS } from './art.js';
import { CITY, PROVINCES } from './map.js';
import { CARD_TYPES, GOODS, GOOD_NAMES, GOD_NAMES, PRICE, BUILD_VALUE, STORE_SIZE, MERCATOR_MONEY } from './cards.js';

const RED = 0, BLUE = 1;
const PLAYERS = [{ color: 'red' }, { color: 'blue' }];
// 図の中の都市の品（ゲームでは配るたびに変わるので、図では決めておく）
const CITY_GOODS = { novaria: 'food', aquileia: 'tool', massilia: 'wine' };
// ローマ・ノウァリア・アクィレイアの3角形の道
const ROAD_AQUILEIA_ROMA = 20;

// 地図の一部。keep：名前を残す都市、provinces：残す州、box：[x, y, 幅, 高さ]（地図の座標）
function mapCrop({ houses = {}, colonists = [], bonus = {}, glowCities = [], keep, provinces = [], box, scale }) {
    const view = {
        players: PLAYERS,
        houses: Object.fromEntries(Object.keys(CITY).map(id => [id, houses[id] ?? []])),
        colonists: colonists.map((c, id) => ({ id, kind: 'land', city: null, road: null, ...c })),
        cityGoods: Object.fromEntries(Object.keys(CITY).map((id, i) => [id, CITY_GOODS[id] ?? GOODS[i % GOODS.length]])),
        bonus: Object.fromEntries(PROVINCES.map(pr => [pr.id, bonus[pr.id] ?? { good: 'brick', active: true }]))
    };
    const template = document.createElement('template');
    template.innerHTML = renderMap(view, { glowCities });
    const svgNode = template.content.querySelector('svg');
    // 関係のない都市の名前と州の印を外す（切り取りの縁で、文字が半分に切れないように）
    svgNode.querySelectorAll('.city').forEach(g => {
        if (!keep.includes(g.dataset.cityId)) g.querySelector('.city-name')?.remove();
        g.removeAttribute('data-city');
    });
    const names = new Set(provinces.map(id => PROVINCES.find(p => p.id === id).ja));
    svgNode.querySelectorAll('.province').forEach(g => { if (!names.has(g.querySelector('.pr-name').textContent)) g.remove(); });
    const [x, y, w, h] = box;
    svgNode.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    svgNode.setAttribute('width', Math.round(w * scale));
    svgNode.setAttribute('height', Math.round(h * scale));
    svgNode.setAttribute('class', 'pic-map');
    svgNode.setAttribute('aria-hidden', 'true');
    return svgNode.outerHTML;
}

const coin = '<svg class="gi" aria-hidden="true"><use href="#i-coin"/></svg>';
const goods = (good, n = 1) => Array.from({ length: n }, () => goodIcon(good)).join('');
// ui.js の手札のカードと同じ形（ui.js は読み込むと画面を作り始めるので、ここに写す）
const card = (type) => `<span class="hcard" style="--god:${GOD_COLORS[CARD_TYPES[type].god]}"><span class="hname">${CARD_TYPES[type].name}</span><span class="hgod">${GOD_NAMES[CARD_TYPES[type].god]}</span></span>`;
const house = (owner) => `<svg class="gi pic-house" style="color:${PLAYER_COLORS[PLAYERS[owner].color]}" aria-hidden="true"><use href="#i-house"/></svg>`;

const panel = (body, cls = '') => `<div class="pic-panel ${cls}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 建築家：植民者を道へ動かし、道の両端の都市に家を建てる
    architect: () => `<div class="pic">${panel(mapCrop({
        colonists: [{ owner: RED, road: ROAD_AQUILEIA_ROMA }],
        glowCities: ['aquileia'],
        keep: ['roma', 'aquileia', 'novaria'], box: [255, 112, 165, 130], scale: 1
    }), 'pic-sea')}
        ${caption(['植民者をローマから道の上へ動かす', `道の端の${CITY.aquileia.ja}に家を建てられる（ローマには建てない）`])}</div>`,

    // 家を建てる：品と、表の値 ×（建てたあとの家の数）のお金
    build: () => {
        const good = CITY_GOODS.aquileia;
        return `<div class="pic">${panel(mapCrop({
            houses: { aquileia: [BLUE, RED] },
            keep: ['aquileia'], box: [328, 110, 76, 54], scale: 1.3
        }), 'pic-sea')}
            ${caption([`${GOOD_NAMES[good]}の都市の2軒目`, `${coin}${BUILD_VALUE[good]} × 2 = <b>${BUILD_VALUE[good] * 2}</b> と ${goods('brick')}${goods(good)}`])}</div>`;
    },

    // 属州総督：州を選んで生産させる
    prefect: () => `<div class="pic">${panel(mapCrop({
        houses: { novaria: [RED], aquileia: [RED, BLUE] },
        bonus: { italia: { good: 'wine', active: true } },
        keep: ['novaria', 'aquileia'], provinces: ['italia'], box: [248, 112, 174, 166], scale: 0.95
    }), 'pic-sea')}
        ${caption([`${PROVINCES.find(p => p.id === 'italia').ja}を選ぶと、${goods('wine')}は自分に`, `家ごとに、その都市の品が持ち主に（${house(RED)}${goods(CITY_GOODS.novaria)}${goods(CITY_GOODS.aquileia)}・${house(BLUE)}${goods(CITY_GOODS.aquileia)}）`])}</div>`,

    // 商人：お金を受け取り、2種類まで売り買い
    mercator: () => `<div class="pic">${panel(`${card('mercator')}`)}
        ${caption([`まず ${coin}${MERCATOR_MONEY} を受け取る`, `${goods('wine', 2)}を売る：${PRICE.wine} × 2 = <b>${PRICE.wine * 2}</b>`, `${goods('cloth')}を買う：<b>${PRICE.cloth}</b> 払う`])}</div>`,

    // 倉庫：12マス。植民者も1マスを使う
    store: () => {
        const items = [...['brick', 'food', 'food', 'tool', 'wine', 'cloth'].map(g => goodIcon(g)),
            '<svg class="gi col-ico" aria-hidden="true"><use href="#c-land"/></svg>', '<svg class="gi col-ico" aria-hidden="true"><use href="#c-sea"/></svg>'];
        const slots = Array.from({ length: STORE_SIZE }, (_, i) => `<span class="pic-slot">${items[i] ?? ''}</span>`).join('');
        return `<div class="pic">${panel(`<span class="pic-store">${slots}</span>`)}
            ${caption([`品${items.length - 2}つ＋植民者2人で ${items.length}/${STORE_SIZE}`, `あと${STORE_SIZE - items.length}つまで受け取れる`])}</div>`;
    },

    // 得点：神ごとに、1枚あたりの点 × カードの枚数
    score: () => `<div class="pic">${panel(`${card('architect')}${card('consul')}`)}
        ${caption([`${GOD_NAMES.jupiter}のカード2枚`, 'れんが以外の都市の家が6軒なら', `6 × 2 = <b>12点</b>`])}</div>`
};

export const pic = (name) => SCENES[name]();
