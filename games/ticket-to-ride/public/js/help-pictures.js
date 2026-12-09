/**
 * 遊び方の図：画面と同じ部品（地図・列車カード・目的地の札）で、小さな場面を描く（docs/help-pictures.md）
 * 地図は本物の mapSvg を描き、viewBox で一部だけを切り取る
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：ticket / start / draw / claim / double / points / longest / end
 */

import { mapSvg, cardSvg, PLAYER_COLORS, LINE_ICONS } from './art.js';
import { CITIES, ROUTES, TICKETS, LOCO, ROUTE_POINTS, LONGEST_BONUS } from './map.js';

const ME = 0; // 図の中の自分（青）
const OTHER = 1; // 図の中の相手（赤）

// 2都市の間の路線の id（複線は色で選ぶ）
function route(a, b, color) {
    const found = ROUTES.find(r => ((r.a === a && r.b === b) || (r.a === b && r.b === a)) && (!color || r.color === color));
    return found.id;
}

// 地図の一部（box：切り取る範囲 "x y w h"。claims：[路線の id, 持ち主]。wide：横長の切り取りは幅いっぱいに描く。cities：名前を出す都市）
function map(box, { claims = [], wide = false, cities = [], ...opts } = {}) {
    const claimed = [];
    claims.forEach(([id, owner]) => { claimed[id] = owner; });
    const names = new Set(cities.map(id => CITIES[id].name));
    return mapSvg({ claimed, ...opts })
        // 場面に関わる都市の名前だけを残す（切り取りの縁で、ほかの名前が半分に切れないように）
        .replace(/<text [^>]*>([^<]*)<\/text>/g, (text, name) => names.has(name) ? text : '')
        .replace('viewBox="0 0 1000 700"', `viewBox="${box}"`)
        .replace('class="map-svg"', `class="map-svg pic-map${wide ? ' pic-map-wide' : ''}"`)
        .replace('role="img" aria-label="北米の地図"', 'aria-hidden="true"');
}

const card = (color, n = 0) => `<span class="pic-card">${cardSvg(color)}${n ? `<b>${n}</b>` : ''}</span>`;
const cards = (color, n) => Array.from({ length: n }, () => card(color)).join('');
const ticket = (t) => `<span class="ticket pic-ticket"><span class="tk-name">${CITIES[t.a].name} – ${CITIES[t.b].name}</span><b class="tk-pts">${t.points}</b></span>`;
// 長さ n の列車（地図の車両と同じ角の丸い四角）
const cars = (n, color = PLAYER_COLORS[ME]) => `<svg class="pic-cars" viewBox="0 0 ${n * 12} 10" style="width:${n * 12}px" aria-hidden="true">${Array.from({ length: n }, (_, i) =>
    `<rect x="${i * 12 + 1}" y="1" width="10" height="8" rx="2" fill="${color}"/>`).join('')}</svg>`;
const num = (n) => `<span class="pic-num">${n}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const findTicket = (a, b) => TICKETS.find(t => t.a === a && t.b === b);

const SCENES = {
    // 目的地：2都市を自分の線路でつなぐ
    ticket: () => {
        const t = findTicket('calgary', 'saltlakecity');
        return row(`${map('150 0 300 400', {
            cities: ['calgary', 'helena', 'saltlakecity'],
            claims: [[route('calgary', 'helena'), ME], [route('helena', 'saltlakecity'), ME]],
            ticketCities: new Map([['calgary', 'done'], ['saltlakecity', 'done']])
        })}${caption([
            ticket(t),
            `つながった ${arrow} <b>+${t.points}点</b>`,
            `つながらない ${arrow} <b>−${t.points}点</b>`
        ])}`);
    },

    // はじめに：列車カード4枚、目的地3枚から2枚以上
    start: () => row(caption([
        `${card('red')}${card('blue')}${card('green')}${card(LOCO)} 列車カード4枚`,
        `<span class="pic-tickets">${LINE_ICONS.ticket.repeat(3)}</span> 目的地3枚 ${arrow} 2枚以上を残す`
    ]), 'pic-plain'),

    // カードを2枚引く：表の機関車は1枚で終わり
    draw: () => row(`<div class="pic-market">
        <span class="pic-slot">${card('red')}${num(1)}</span>
        <span class="pic-slot">${card(LOCO)}<span class="pic-note">1枚で終わり</span></span>
        <span class="pic-slot">${card('blue')}</span>
        <span class="pic-slot">${card('blue')}${num(2)}</span>
        <span class="pic-slot">${card('white')}</span>
        <span class="pic-slot"><span class="pic-deck"></span><span class="pic-note">山</span></span>
    </div>${caption([`表か山から2枚。表の${card(LOCO)}機関車を取るなら、それ1枚だけ`])}`, 'pic-stack'),

    // 路線を引く：長さの数だけ同じ色を払う。機関車はどの色にもなる
    claim: () => row(`${map('130 318 370 90', { wide: true, cities: ['saltlakecity', 'denver'], selected: route('saltlakecity', 'denver', 'red') })}${caption([
        `赤の3両 ${arrow} ${cards('red', 3)}`,
        `または ${cards('red', 2)}${card(LOCO)}`,
        `灰色 ${arrow} ${cards('green', 2)} どの色でも1色に`
    ])}`),

    // 複線：2〜3人なら、片方が引かれるともう片方は使えない
    double: () => row(`${map('130 318 370 90', {
        wide: true,
        cities: ['saltlakecity', 'denver'],
        claims: [[route('saltlakecity', 'denver', 'red'), OTHER]],
        blocked: new Set([route('saltlakecity', 'denver', 'yellow')])
    })}${caption(['同じ人は両方を引けない', '2〜3人なら、もう片方は使えない（薄い方）'])}`),

    // 路線の点：長さで決まる
    points: () => row(`<div class="pic-points">${Object.entries(ROUTE_POINTS).map(([len, pts]) =>
        `<span>${cars(Number(len))}</span><b>${pts}点</b>`).join('')}</div>`, 'pic-plain'),

    // 一番長く続いた線路
    longest: () => row(`${map('585 170 400 170', {
        wide: true,
        cities: ['duluth', 'chicago', 'pittsburgh', 'newyork'],
        claims: [[route('duluth', 'chicago'), ME], [route('chicago', 'pittsburgh', 'orange'), ME], [route('pittsburgh', 'newyork', 'white'), ME]]
    })}${caption([`3 + 3 + 2 = <b>8両</b> 続いている`, `一番長い人に <b>+${LONGEST_BONUS}点</b>`])}`),

    // 終わり：列車が2両以下になったら、全員あと1回
    end: () => row(caption([
        `残りの列車 ${cars(2)} <b>2両以下</b>`,
        `${arrow} その人も含めて、全員があと1回ずつ`
    ]), 'pic-plain')
};

export const pic = (name) => SCENES[name]();
