/**
 * 遊び方の図：画面と同じ部品（道の盤のマス・鉄道の盤・牛のカード・労働者の印）で、小さな場面を描く
 * 道のマスは board-view.js の nodeSvg で描き、transform で横一列に並べ直す
 * 鉄道は rail-view.js で全体を描き、viewBox で一部を切り取る
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：move / toll / income / deliver / build / station
 */

import BoardView, { posOf } from './board-view.js';
import RailView, { railPos } from './rail-view.js';
import { TRAIL, BUILDINGS, BREEDS, PLAYER_COLORS, TOLL, NEUTRAL, STATIONS, CITIES, CITY_BY_ID } from './data.js';
import { transportCost } from './rules.js';

const ME = 0;
const OTHER = 1;

// 道のマス（board-view.js の nodeSvg をそのまま使う。中で this を使うのは teepeeSvg だけ）
const NODE_CTX = { teepeeSvg: BoardView.prototype.teepeeSvg };
function node(id, tile, x, y) {
    const p = posOf(id);
    return `<g transform="translate(${x - p.x} ${y - p.y})">${BoardView.prototype.nodeSvg.call(NODE_CTX, id, TRAIL[id], tile, false)}</g>`;
}
// 牧場主（board-view.js の render と同じ形）
const pawn = (x, y, seat = ME) => `<g class="pawn active" transform="translate(${x} ${y})"><path d="M0 0 L-7 -14 A8 8 0 1 1 7 -14 Z" fill="${PLAYER_COLORS[seat]}"/></g>`;
const trailLine = (x1, x2, y) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" class="trail-line"/>`;
const svgText = (x, y, text, cls = 'pic-step') => `<text x="${x}" y="${y}" class="${cls}" text-anchor="middle">${text}</text>`;
const scene = (viewBox, body, cls = 'pic-svg') => {
    const [x, y, w, h] = viewBox.split(' ').map(Number);
    return `<svg class="${cls}" viewBox="${viewBox}" aria-hidden="true"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="board-bg"/>${body}</svg>`;
};

// ui.js の cardHtml（牛のカード）と workerChip と同じ形（ui.js は読み込むと画面を作るので、ここに写す）
const cow = (breed, cls = '') => {
    const b = BREEDS[breed];
    return `<span class="card cattle ${cls}" style="--breed:${b.color}"><span class="card-value">${b.value}</span><span class="card-name">${b.name}</span></span>`;
};
const workerShort = { cowboy: 'カ', craftsman: '職', engineer: '技' };
const workerChip = (w) => `<span class="wk wk-${w}">${workerShort[w]}</span>`;

const panel = (body, cls = '') => `<div class="pic-panel ${cls}" aria-hidden="true">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 鉄道の盤を描いて、viewBox で切り取る（engine：機関車の位置。stations・cities：false なら駅・都市の札を外す）
function railScene(viewBox, engine, cls, { stations = true, cities = true } = {}) {
    const root = document.createElement('div');
    const state = {
        n: 1,
        phase: 'help',
        turn: { seat: -1 },
        stations: STATIONS.map(() => ({ discs: [], master: null })),
        players: [{ seat: ME, engine, cities: Object.fromEntries(CITIES.map(c => [c.id, 0])) }]
    };
    new RailView(root).render(state);
    const svg = root.querySelector('svg');
    if (!cities) svg.querySelectorAll('.city').forEach(g => g.remove());
    if (!stations) svg.querySelectorAll('[data-space]').forEach(g => { if (!Number.isInteger(Number(g.dataset.space))) g.remove(); });
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('class', `rail-svg ${cls}`);
    svg.setAttribute('aria-hidden', 'true');
    return svg.outerHTML;
}

const BUILD_PER = NEUTRAL.B.find(e => e.e === 'build').per;
const HELP_BUILDING = 4;
const WICHITA = CITY_BY_ID.wichita;
const ENGINE_AT = 2;
const FIRST_STATION = STATIONS[0];

const SCENES = {
    // 進む：建物・災害・ティーピーだけを1歩と数える
    move: () => {
        const y = 62;
        const xs = [36, 94, 150, 206, 262, 318];
        const body = trailLine(xs[0], xs[5], y)
            + node('A', { id: 'A' }, xs[0], y)
            + node('A1', null, xs[1], y)
            + node('flood1', { t: 'hazard', type: 'flood', vp: 2, hand: '' }, xs[2], y)
            + node('A2', null, xs[3], y)
            + node('A3', { t: 'building', n: 2, owner: OTHER }, xs[4], y)
            + node('T1', { color: 'green' }, xs[5], y)
            + svgText(xs[1], y - 26, '0', 'pic-step zero') + svgText(xs[2], y - 30, '1') + svgText(xs[3], y - 26, '0', 'pic-step zero')
            + svgText(xs[4], y - 30, '2') + svgText(xs[5], y - 30, '3')
            + pawn(xs[0], y - 28);
        return `<div class="pic pic-stack">
            ${panel(scene('6 10 342 92', body, 'pic-svg pic-trail'))}
            ${caption(['点線の空きマスは数えない。この例で3歩'])}
        </div>`;
    },

    // 通行料：手の印1つにつき、人数で決まった額
    toll: () => {
        const y = 40;
        const body = trailLine(30, 110, y)
            + node('A1', { t: 'building', n: 7, owner: OTHER }, 30, y)
            + node('T1', { color: 'green' }, 110, y);
        const rows = Object.entries(TOLL).map(([n, fee]) => `${n}人：<span class="pic-hand g"></span>$${fee.g}・<span class="pic-hand b"></span>$${fee.b}`);
        return `<div class="pic">
            ${panel(scene('0 4 142 74', body, 'pic-svg pic-toll'))}
            ${caption(['下の丸が手の印（緑・黒）。1つにつき', ...rows])}
        </div>`;
    },

    // 収入：違う品種の繁殖値の合計（同じ品種は1回だけ）
    income: () => {
        const hand = ['jersey', 'dutch', 'dutch', 'holstein'];
        const values = [...new Set(hand)].map(b => BREEDS[b].value);
        return `<div class="pic">
            ${panel(hand.map((b, i) => `<span class="pic-cow">${cow(b, i === 2 ? 'dim' : '')}${i === 2 ? '<span class="pic-mark ng">✕</span>' : ''}</span>`).join(''))}
            ${caption([`${values.join(' + ')} = <strong>${values.reduce((a, b) => a + b, 0)}</strong>`, '2枚目のダッチベルトは数えない'])}
        </div>`;
    },

    // 配達：機関車より先の × の数だけ運賃
    deliver: () => `<div class="pic pic-stack">
        ${panel(railScene('20 14 310 102', ENGINE_AT, 'pic-rail', { stations: false }))}
        ${caption([`収入${WICHITA.value}以上なら${WICHITA.name}（${WICHITA.value}）へ配達できる`, `機関車（${ENGINE_AT}）と都市の間の × が1つ → 運賃 $${transportCost(ENGINE_AT, WICHITA.value)}`])}
    </div>`,

    // 建てる：職人の数までの建物を、職人1人につき$2
    build: () => {
        const def = BUILDINGS[HELP_BUILDING];
        const body = node('A1', { t: 'building', n: HELP_BUILDING, owner: ME }, 32, 32);
        return `<div class="pic">
            ${panel(`<span class="pic-row">${Array.from({ length: def.craft }, () => workerChip('craftsman')).join('')}</span><span class="pic-money">$${def.craft * BUILD_PER}</span>${arrow}${scene('0 2 64 62', body, 'pic-svg pic-tile')}`)}
            ${caption([`建物${HELP_BUILDING}は職人${def.craft}人、$${def.craft * BUILD_PER}で、${def.vp}点`, '下の丸は、ほかの人が払う手の印'])}
        </div>`;
    },

    // 駅：待避線に止まると、払って駅を改良できる
    station: () => {
        const p = railPos(FIRST_STATION.space);
        return `<div class="pic">
            ${panel(railScene(`${p.x - 108} 6 216 84`, FIRST_STATION.space, 'pic-rail pic-station', { cities: false }))}
            ${caption([`駅に止まって$${FIRST_STATION.cost}払うと${FIRST_STATION.vp}点`, '駅長が残っていれば、労働者1人を駅長にできる'])}
        </div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
}
