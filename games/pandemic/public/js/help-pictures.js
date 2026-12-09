/**
 * 遊び方の図：画面と同じ部品（世界地図・都市カード・病原体）で、小さな場面を描く（docs/help-pictures.md）
 * 地図は本物の mapSvg を描き、viewBox で一部だけを切り取る
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：turn / move / treat / share / cure / outbreak / end
 */

import { mapSvg } from './map.js';
import {
    CITIES, COLOR_NAMES, cityId, ACTIONS_PER_TURN, INFECTION_RATES, HAND_LIMIT, MAX_OUTBREAKS, MAX_STATIONS
} from './cities.js';

const CURE_CARDS = 5; // 治療薬に要る同じ色のカード（科学者は1枚少ない。game.js の needForCure と同じ）
const id = (en) => cityId(en);

// 地図の一部（box：切り取る範囲 "x y w h"。cubes：{英名: [青,黄,黒,赤]}。pawns：[英名, 役割]。names：名前を出す都市の英名）
function map(box, { cubes = {}, pawns = [], stations = [], names = [], reach = [], focus, width = 150 } = {}) {
    const view = {
        players: pawns.map(([en, role], i) => ({ id: i, city: id(en), role })),
        current: 0,
        infected: [],
        stations: stations.map(id),
        cubes: CITIES.map(c => cubes[c.en] ?? [0, 0, 0, 0])
    };
    const keep = new Set(names.map(en => CITIES[id(en)].name));
    return mapSvg(view, { reach: new Set(reach.map(id)), focus: focus === undefined ? undefined : id(focus) })
        // 場面に関わる都市の名前だけを残す（切り取りの縁で、ほかの名前が半分に切れないように）
        .replace(/<text [^>]*>([^<]*)<\/text>/g, (text, name) => keep.has(name) ? text : '')
        .replace(/viewBox="[^"]*"/, `viewBox="${box}"`)
        .replace('preserveAspectRatio="xMaxYMin meet"', `preserveAspectRatio="xMidYMid meet" style="width:${width}px"`)
        .replace('class="map-svg"', 'class="map-svg pic-map"')
        .replace('role="img" aria-label="世界地図"', 'aria-hidden="true"');
}

// ui.js の cardHtml と同じ形の都市カード
const card = (en) => {
    const c = CITIES[id(en)];
    return `<span class="card c${c.color} ${c.name.length >= 6 ? 'long' : ''}"><b>${c.name}</b></span>`;
};
// ui.js の cubeHtml と同じ病原体
const cube = (color, n = 1) => `<span class="cube c${color}"></span>`.repeat(n);
const miniCard = (kind) => `<span class="mini-card ${kind}"></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const step = (n, body) => `<div class="pic-step"><span class="pic-num">${n}</span>${body}</div>`;

const SCENES = {
    // 手番の流れ：アクション4回 → カード2枚 → 感染
    turn: () => row(`<div class="pic-flow">
        ${step(1, `<b>アクション×${ACTIONS_PER_TURN}</b>`)}
        ${step(2, `${miniCard('pc')}${miniCard('pc')} <b>2枚引く</b>`)}
        ${step(3, `${miniCard('ic')} <b>感染</b>`)}
    </div>${caption([
        `感染率 <span class="pic-rates">${INFECTION_RATES.map((n, i) => `<span class="${i === 0 ? 'on' : ''}">${n}</span>`).join('')}</span>`,
        `今の感染率の枚数だけ${miniCard('ic')}をめくり、1個ずつ置く`,
        `手札は${HAND_LIMIT}枚まで`
    ])}`, 'pic-stack'),

    // 移動：線でつながった都市へ（車・船）。カードを捨てる直行便・チャーター便
    move: () => row(`${map('138 100 180 190', {
        pawns: [['Atlanta', 'medic']],
        names: ['Atlanta', 'Chicago'],
        reach: ['Chicago', 'Washington', 'Miami'],
        width: 160
    })}${caption([
        '<b>車・船</b>：線の先の都市へ',
        `<b>直行便</b>：行き先の${card('Miami')}を捨てる`,
        `<b>チャーター便</b>：今いる都市の${card('Atlanta')}を捨てて、どこへでも`
    ])}`),

    // 治療：1個取り除く（治療薬のある色は全部）
    treat: () => {
        const box = '530 72 110 76';
        return row(`<div class="pic-pair">
            ${map(box, { cubes: { Milan: [3, 0, 0, 0] }, pawns: [['Milan', 'scientist']], names: ['Milan'], width: 100 })}
            ${arrow}
            ${map(box, { cubes: { Milan: [2, 0, 0, 0] }, pawns: [['Milan', 'scientist']], names: ['Milan'], width: 100 })}
        </div>${caption([
            `${cube(0, 3)} ${arrow} ${cube(0, 2)}`,
            '今いる都市から1個取る',
            `治療薬のある色なら ${cube(0, 3)} ${arrow} 0個`
        ])}`);
    },

    // 共有：同じ都市にいる仲間に、その都市のカードを渡す
    share: () => row(`${map('445 105 100 80', {
        pawns: [['Paris', 'researcher'], ['Paris', 'dispatcher']],
        names: ['Paris'],
        width: 100
    })}${caption([
        `2人ともパリにいる ${arrow} ${card('Paris')}を渡せる`,
        `${card('London')}は渡せない <span class="pic-mark ng">✕</span>（研究員は別）`
    ])}`),

    // 治療薬：研究所で、同じ色の都市カードを5枚
    cure: () => row(`<div class="pic-hand">${['London', 'Paris', 'Milan', 'Essen', 'Madrid'].map(card).join('')}</div>${caption([
        `研究所 <svg class="pic-station" viewBox="-8 -9 16 16" aria-hidden="true"><path class="m-station" d="M-7 6V-1L0 -8L7 -1V6Z"/></svg> で同じ色を${CURE_CARDS}枚捨てる ${arrow} <b>${COLOR_NAMES[0]}の治療薬</b>`,
        `研究所は${MAX_STATIONS}つまで。科学者は${CURE_CARDS - 1}枚でよい`
    ])}`, 'pic-stack'),

    // アウトブレイク：3個の都市にもう1個 → つながった都市へ1個ずつ
    outbreak: () => row(`${map('148 262 142 218', {
        cubes: { Lima: [0, 3, 0, 0], Bogota: [0, 1, 0, 0], 'Mexico City': [0, 1, 0, 0], Santiago: [0, 1, 0, 0] },
        names: ['Lima', 'Bogota'],
        focus: 'Lima',
        width: 132
    })}${caption([
        `リマ ${cube(1, 3)} にもう1個`,
        `${arrow} 置かずに、線の先の都市へ ${cube(1)} を1個ずつ`,
        `アウトブレイクが<b>${MAX_OUTBREAKS}回</b>で負け`
    ])}`),

    // 勝ちと負け
    end: () => row(`<div class="pic-cures">${COLOR_NAMES.map((name, color) => `<span class="pic-cure c${color}">${name}</span>`).join('')}</div>${caption([
        `<b>勝ち</b>：4色の治療薬がそろう`,
        `<b>負け</b>：アウトブレイク${MAX_OUTBREAKS}回・病原体が足りない・${miniCard('pc')}が2枚引けない`
    ])}`, 'pic-stack')
};

export const pic = (name) => SCENES[name]();
