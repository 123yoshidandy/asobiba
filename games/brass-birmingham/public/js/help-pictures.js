/**
 * 遊び方の図：本物の地図（MapView）に小さな盤面を描かせ、viewBox で一部を切り取る。手札のカードと産業の札も画面と同じ形
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：build / network / sell / coal / flip / score
 */

import MapView from './map-view.js';
import { industryBadge } from './art.js';
import {
    INDUSTRIES, MERCHANTS, LOCATIONS, PLAYER_COLORS, PLAYER_COLOR_NAMES, MERCHANT_LINK_VP,
    CANAL_COST, RAIL_COST, DOUBLE_RAIL_COST, tileDef
} from './data.js';
import { locationLinkValue } from './rules.js';

const RED = 0, BLUE = 1;

const tile = (owner, industry, level, { flipped = false, cubes = 0 } = {}) => ({ owner, industry, level, flipped, cubes });
const placeName = (id) => (LOCATIONS[id] ?? MERCHANTS[id]).name;

// 地図の一部を描く。keep：残す町・商人。box：[x, y, 幅, 高さ]（地図の座標）。scale：表示の倍率
function mapCrop({ board = {}, links = {}, merchants = {}, marks = null, keep, box, scale }) {
    const holder = document.createElement('div');
    const view = new MapView(holder);
    const state = { numPlayers: 4, era: 'canal', board, links, merchants };
    view.setup(state);
    view.render(state, { marks });
    const svgNode = view.svg;
    // 関係のない町・商人・つながりを外す（切り取りの縁で、名前が半分に切れないように）
    const names = new Set(keep.map(placeName));
    svgNode.querySelectorAll('.town, .merchant').forEach(g => {
        if (!names.has(g.querySelector('.town-name, .merchant-name')?.textContent)) g.remove();
    });
    const points = new Set(keep.map(id => { const p = LOCATIONS[id] ?? MERCHANTS[id]; return `${p.x},${p.y}`; }));
    svgNode.querySelectorAll('.layer-links line').forEach(line => {
        const ends = [`${line.getAttribute('x1')},${line.getAttribute('y1')}`, `${line.getAttribute('x2')},${line.getAttribute('y2')}`];
        if (!ends.every(p => points.has(p))) line.remove();
    });
    const [x, y, w, h] = box;
    svgNode.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    svgNode.setAttribute('width', Math.round(w * scale));
    svgNode.setAttribute('height', Math.round(h * scale));
    svgNode.setAttribute('class', 'pic-map');
    svgNode.setAttribute('aria-hidden', 'true');
    svgNode.removeAttribute('role');
    svgNode.removeAttribute('aria-label');
    return svgNode.outerHTML;
}

// 地図と同じタイルだけを並べた小さな SVG（MapView の tileNode をそのまま使う）
function tilesSvg(tiles) {
    const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const size = 40, gap = 30;
    tiles.forEach((t, i) => holder.append(MapView.prototype.tileNode.call(null, { x: 4 + i * (size + gap), y: 4, w: size, h: size }, t)));
    const w = 8 + tiles.length * size + (tiles.length - 1) * gap;
    holder.setAttribute('viewBox', `0 0 ${w} 48`);
    holder.setAttribute('width', Math.round(w * 1.1));
    holder.setAttribute('height', Math.round(48 * 1.1));
    holder.setAttribute('class', 'pic-map');
    holder.setAttribute('aria-hidden', 'true');
    // タイルの間の矢印
    for (let i = 1; i < tiles.length; i++) {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', 4 + i * (size + gap) - gap / 2);
        text.setAttribute('y', 30);
        text.setAttribute('class', 'pic-svg-arrow');
        text.textContent = '→';
        holder.append(text);
    }
    return holder.outerHTML;
}

// ui.js の手札のカードと同じ形（ui.js は読み込むと画面を作り始めるので、ここに写す）
const locCard = (loc) => `<span class="card loc"><span class="card-sub">場所</span><span class="card-title">${placeName(loc)}</span></span>`;
const indCard = (industries) => `<span class="card ind"><span class="card-sub">${industries.map(industryBadge).join('')}産業</span><span class="card-title">${industries.map(i => INDUSTRIES[i].name).join('・')}</span></span>`;

const panel = (body, cls = '') => `<div class="pic-panel ${cls}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const who = (seat) => `<b class="pic-who" style="--c:${PLAYER_COLORS[seat]}">${PLAYER_COLOR_NAMES[seat]}</b>`;
const ind = (industry) => `${industryBadge(industry)}${INDUSTRIES[industry].name}`;

// 横に並んだ2つの町（スタッフォードとキャノック）の切り取り
const STAFFORD_CANNOCK = { keep: ['stafford', 'cannock'], box: [155, 428, 278, 178] };

const SCENES = {
    // 建てる：場所カードならその町に。いちばん低いレベルのタイルから
    build: () => `<div class="pic">${panel(`<span class="pic-cards">${locCard('stafford')}${indCard(['cotton', 'manufacturer'])}</span>${arrow}${mapCrop({
        board: { 'stafford:0': tile(RED, 'manufacturer', 1) },
        marks: { slots: ['stafford:0'], links: [] },
        keep: ['stafford'], box: [150, 428, 110, 80], scale: 1
    })}`)}
        ${caption(['場所カード：その町に（つながっていなくてよい）', '産業カード：自分のネットワークの町に', `町の丸い印の産業だけ建てられる（${ind('manufacturer')}）`])}</div>`,

    // ネットワーク：自分のネットワークに隣り合うつながりに線を引く
    network: () => `<div class="pic">${panel(mapCrop({
        board: { 'stafford:0': tile(RED, 'manufacturer', 1) },
        links: { 'stafford-cannock': RED },
        keep: STAFFORD_CANNOCK.keep, box: STAFFORD_CANNOCK.box, scale: 0.8
    }))}
        ${caption([`自分の町から、隣の町へ${who(RED)}の運河`, `運河 <b>£${CANAL_COST}</b>・鉄道 <b>£${RAIL_COST}</b>＋石炭1（2本 <b>£${DOUBLE_RAIL_COST}</b>）`])}</div>`,

    // 売る：品を買う商人につながったタイルを、ビールを使って裏返す
    sell: () => {
        const def = tileDef('cotton', 1);
        return `<div class="pic">${panel(mapCrop({
            board: { 'stoke:0': tile(RED, 'cotton', 1) },
            links: { 'warrington-stoke': RED },
            merchants: { 'warrington:0': { tile: 'cotton', beer: 1 }, 'warrington:1': { tile: 'manufacturer', beer: 1 } },
            marks: { slots: ['stoke:0'], links: [] },
            keep: ['warrington', 'stoke'], box: [8, 30, 280, 190], scale: 0.8
        }))}
            ${caption([`${ind('cotton')}を、${INDUSTRIES.cotton.short}を買う商人へ（ビール${def.beer}つ）`])}</div>`;
    },

    // 石炭：つながった一番近い炭鉱から（だれのものでも）
    coal: () => `<div class="pic">${panel(mapCrop({
        board: { 'stafford:0': tile(RED, 'manufacturer', 1), 'cannock:1': tile(BLUE, 'coal', 1, { cubes: tileDef('coal', 1).produce }) },
        links: { 'stafford-cannock': BLUE },
        marks: { slots: ['stafford:0'], links: [] },
        keep: STAFFORD_CANNOCK.keep, box: STAFFORD_CANNOCK.box, scale: 0.8
    }))}
        ${caption([`${ind('manufacturer')}（レベル1）は石炭${tileDef('manufacturer', 1).coal}つ`, `線でつながった${who(BLUE)}の${ind('coal')}から取れる`])}</div>`,

    // 資源がなくなると裏返り、持ち主の収入が上がる
    flip: () => {
        const def = tileDef('coal', 1);
        return `<div class="pic">${panel(tilesSvg([tile(BLUE, 'coal', 1, { cubes: 1 }), tile(BLUE, 'coal', 1, { flipped: true })]))}
            ${caption(['最後の石炭が使われると裏返る', `持ち主の収入が${def.income}段上がる`, `右上の数は、時代の終わりの点（${def.vp}点）`])}</div>`;
    },

    // 時代の終わり：自分のリンクは、両端の町の裏返ったタイルのリンクの点
    score: () => {
        const board = { 'stafford:0': tile(RED, 'manufacturer', 1, { flipped: true }), 'cannock:1': tile(BLUE, 'coal', 1, { flipped: true }) };
        const state = { board };
        const a = locationLinkValue(state, 'stafford');
        const b = locationLinkValue(state, 'cannock');
        return `<div class="pic">${panel(mapCrop({ board, links: { 'stafford-cannock': RED }, keep: STAFFORD_CANNOCK.keep, box: STAFFORD_CANNOCK.box, scale: 0.8 }))}
            ${caption([`${who(RED)}の線：${a} + ${b} = <b>${a + b}点</b>（商人の町は${MERCHANT_LINK_VP}点）`, 'だれのタイルでも、裏返っていれば数える'])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
