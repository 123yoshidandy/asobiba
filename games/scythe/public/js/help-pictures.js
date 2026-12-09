/**
 * 遊び方の図：画面と同じ部品（マットの区画・地図の六角とユニット・戦闘カード）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：mat / move / produce / combat / score
 * 地図は本物の BoardView を画面の外の div に描かせ、viewBox で一部を切り取る（ticket-to-ride の mapSvg の切り取りと同じ考え）
 */

import BoardView, { hexCenter, RES_COLORS, RES_GLYPH } from './board-view.js';
import { MAP, MATS, BOTTOMS, BOTTOM_INFO, FACTIONS, TERRAINS, isRiver } from './data.js';
import { tierOf } from './rules.js';

const HEX_R = 10;          // board-view.js の六角の半径
const POWER_MAX_IN_COMBAT = 7;

const panel = (body, note = '', cls = '') => `<div class="pic-panel ${cls}">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// ui.js の resChip と同じ
const resChip = (k, n) => `<span class="res-chip"><i style="background:${RES_COLORS[k]};color:${k === 'food' ? '#2b2210' : '#fff'}">${RES_GLYPH[k]}</i>${n}</span>`;

// 地図の一部。units：[{ hex, seat, kind }]、res：{ hex: { metal: 2 } }、hexes：切り取る領地、width：表示の幅（px）
function boardCrop({ units = [], res = {}, marks = {}, hexes, width, crosses = [] }) {
    const host = document.createElement('div');
    const view = new BoardView(host);
    const state = {
        encounters: [],
        structures: [],
        res: MAP.hexes.map((_, id) => res[id] ?? {}),
        units: units.map((u, id) => ({ id, ...u })),
        players: [{ faction: 'nordic' }, { faction: 'rusviet' }]
    };
    view.render(state, marks);
    const points = hexes.map(hexCenter);
    const pad = 1;
    const x0 = Math.min(...points.map(p => p.x)) - HEX_R * 0.87 - pad;
    const x1 = Math.max(...points.map(p => p.x)) + HEX_R * 0.87 + pad;
    const y0 = Math.min(...points.map(p => p.y)) - HEX_R - pad;
    const y1 = Math.max(...points.map(p => p.y)) + HEX_R + pad;
    const svg = view.svg;
    svg.setAttribute('viewBox', `${x0.toFixed(2)} ${y0.toFixed(2)} ${(x1 - x0).toFixed(2)} ${(y1 - y0).toFixed(2)}`);
    svg.setAttribute('width', width);
    svg.setAttribute('height', Math.round(width * (y1 - y0) / (x1 - x0)));
    svg.setAttribute('class', 'board-svg pic-map');
    svg.setAttribute('aria-hidden', 'true');
    // 入れない領地に ✕（色だけに頼らない）
    crosses.forEach(id => {
        const p = hexCenter(id);
        svg.insertAdjacentHTML('beforeend', `<g class="pic-cross" transform="translate(${p.x.toFixed(2)},${(p.y + 3).toFixed(2)})"><circle r="2.6"/><path d="M-1.2-1.2 1.2 1.2M1.2-1.2-1.2 1.2"/></g>`);
    });
    return svg.outerHTML;
}

// 移動できる隣の領地（川の向こうと湖は入れない。board の外の本拠地は除く）
const stepsFrom = (hex) => MAP.hexes[hex].adj.filter(a => a < MAP.boardCount && !isRiver(hex, a) && MAP.hexes[a].terrain !== 'lake');

// ui.js の topLabel（アップグレード前）と renderMat の区画と同じ形
const TOP_LABEL = { move: '移動 2体／金1', produce: '生産 2か所', trade: '交易 資源2／人気1', bolster: '支持 力2／札1' };
function matSection(mat, i, { blocked = false, current = false } = {}) {
    const info = BOTTOM_INFO[BOTTOMS[i]];
    const bottom = mat.bottom[i];
    return `<span class="sec${current ? ' current' : ''}${blocked ? ' blocked' : ''}">
        <span class="sec-top">${TOP_LABEL[mat.tops[i]]}</span>
        <span class="sec-bottom">${info.name}<br>${resChip(info.resource, bottom.cost)}${bottom.coins ? ` 金${bottom.coins}` : ''}</span></span>`;
}

const SCENES = {
    // 手番：区画を1つ選び、上段と下段。前の手番と同じ区画は選べない
    mat: () => {
        const mat = MATS.industrial;
        return `<div class="pic pic-stack"><div class="mat-row pic-mat">${[0, 1, 2, 3].map(i => matSection(mat, i, { current: i === 1, blocked: i === 3 })).join('')}</div>${caption([
            '金の枠：今回の区画。上段→下段の順',
            '薄い区画：前の手番に選んだので選べない'
        ])}</div>`;
    },

    // 移動：1マスずつ。川（青い線）の向こうと湖には入れない
    move: () => {
        const from = 31;
        const ok = stepsFrom(from);
        const blocked = MAP.hexes[from].adj.filter(a => a < MAP.boardCount && !ok.includes(a));
        const hexes = [from, ...MAP.hexes[from].adj.filter(a => a < MAP.boardCount)];
        const units = [{ hex: from, seat: 0, kind: 'char' }, { hex: from, seat: 0, kind: 'mech' }];
        return `<div class="pic pic-side">${panel(boardCrop({ units, hexes, width: 170, marks: { hexes: new Set(ok) }, crosses: blocked }))}${caption([
            '光る領地へ1マス動ける',
            `${TERRAINS.lake.name}と、川（青い線）の向こうは✕`
        ])}</div>`;
    },

    // 生産：労働者のいる領地で、労働者1人につき1つ
    produce: () => {
        const [mountain, farm] = [14, 15];
        const units = [{ hex: mountain, seat: 0, kind: 'worker' }, { hex: mountain, seat: 0, kind: 'worker' }, { hex: farm, seat: 0, kind: 'worker' }];
        const res = { [mountain]: { metal: 2 }, [farm]: { food: 1 } };
        return `<div class="pic">${panel(boardCrop({ units, res, hexes: [mountain, farm], width: 170 }))}${caption([
            `${TERRAINS.mountain.name}の労働者2人 → ${resChip('metal', 2)}`,
            `${TERRAINS.farm.name}の1人 → ${resChip('food', 1)}`
        ])}</div>`;
    },

    // 戦闘：力＋戦闘カード（指導者とメックの数まで）。大きい方の勝ち
    combat: () => {
        const side = (faction, units, power, cards) => labeled(`<span class="pic-row"><b class="pic-power" style="--f:${FACTIONS[faction].color};--fi:${FACTIONS[faction].ink}">${power}</b>${cards.map(n => `<span class="ccard pic-ccard">${n}</span>`).join('')}</span>`,
            `${units}・カード${cards.length}枚まで`);
        const me = [4, [3, 2]];
        const you = [5, [3]];
        const sum = ([p, c]) => p + c.reduce((a, b) => a + b, 0);
        return `<div class="pic">${panel(`${side('nordic', '指導者＋メック', ...me)}<span class="pic-vs">対</span>${side('rusviet', 'メック1体', ...you)}`, '', 'pic-col')}${caption([
            `${me[0]} + ${me[1].join(' + ')} = <b>${sum(me)}</b> 対 ${you[0]} + ${you[1].join(' + ')} = ${sum(you)}`,
            `力は${POWER_MAX_IN_COMBAT}まで。大きい方の勝ち`
        ])}</div>`;
    },

    // 得点：人気の段で、星・領地・資源の金が変わる
    score: () => {
        const popularity = 8;
        const tier = tierOf(popularity);
        const stars = 3, territories = 5, resources = 6;
        const tiers = [0, 7, 13].map(p => tierOf(p));
        const col = (t) => `<div class="pic-tier${t.name === tier.name ? ' on' : ''}"><b>人気${t.name}</b><span>星${t.star}</span><span>領地${t.territory}</span><span>資源2つ${t.resource}</span></div>`;
        return `<div class="pic">${panel(`<div class="pic-tiers">${tiers.map(col).join('')}</div>`, `人気${popularity}なら真ん中の段`)}${caption([
            `星${stars}×${tier.star} + 領地${territories}×${tier.territory} + 資源${resources}つ（${resources / 2}組）×${tier.resource}`,
            `= <b>${stars * tier.star + territories * tier.territory + (resources / 2) * tier.resource}金</b>（＋持っている金）`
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
