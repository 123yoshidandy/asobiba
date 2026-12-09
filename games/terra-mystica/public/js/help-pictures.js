/**
 * 遊び方の図：地図と同じ六角の土地・地形の色・建物の形、魔力の器と宗教の段で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く。ui.js の初期化で renderHelpPictures(root) を1回呼ぶ
 *   場面：transform / upgrade / priest / power / burn / leech / town / score
 */

import { BUILDING_PATHS, buildingSvg } from './board-view.js';
import { TERRAINS, TERRAIN_INFO, FACTIONS, BUILDING_INFO, CULT_INFO, PRIEST_SPOTS, TOWN_POWER, CULT_VP, NETWORK_VP } from './data.js';
import { wheelDistance } from './map.js';

// game.js の SPADE_WORKERS と同じ（鋤1つの職人の数。鋤の改良で 3→2→1）
const SPADE_WORKERS = [3, 2, 1];

// 例の勢力：自分は魔女（森）、相手は人魚（湖）
const ME = FACTIONS.witches;
const OTHER = FACTIONS.mermaids;
const color = (faction) => TERRAIN_INFO[faction.terrain].color;

// ---- 六角の土地（board-view.js の hexCenter・HEX_POINTS と同じ形。R=10 の尖り上） ----
const R = 10;
const W = Math.sqrt(3) * R;
const HEX_POINTS = [0, 1, 2, 3, 4, 5].map(i => {
    const a = Math.PI / 180 * (60 * i - 30);
    return `${(R * Math.cos(a)).toFixed(2)},${(R * Math.sin(a)).toFixed(2)}`;
}).join(' ');

// cells：{ c, r, t（地形）, b（建物）, f（建物の勢力）, mark（'pick'：白い枠）, n（右下の小さな数） }
// c は列（奇数の行は半マス右）、r は行
function hexMap(cells, scale = 2.6) {
    const pos = cells.map(cell => ({ ...cell, x: W * (cell.c + (cell.r % 2) * 0.5), y: 1.5 * R * cell.r }));
    const minX = Math.min(...pos.map(p => p.x)) - W / 2 - 1;
    const maxX = Math.max(...pos.map(p => p.x)) + W / 2 + 1;
    const minY = Math.min(...pos.map(p => p.y)) - R - 1;
    const maxY = Math.max(...pos.map(p => p.y)) + R + 1;
    const body = pos.map(p => {
        const at = `translate(${p.x.toFixed(2)},${p.y.toFixed(2)})`;
        let s = `<polygon class="hex" points="${HEX_POINTS}" transform="${at}" fill="${TERRAIN_INFO[p.t].color}"/>`;
        if (p.b) {
            // board-view.js の建物と同じ（白い縁の上に黒い線）
            const fill = color(p.f ?? ME);
            s += `<g transform="${at} scale(1.1)"><path d="${BUILDING_PATHS[p.b]}" fill="${fill}" stroke="#fff8e6" stroke-width="2" stroke-linejoin="round"/><path d="${BUILDING_PATHS[p.b]}" fill="${fill}" stroke="#1b1208" stroke-width=".9" stroke-linejoin="round"/></g>`;
        }
        if (p.mark === 'pick') s += `<polygon class="picked" points="${HEX_POINTS}" transform="${at} scale(.86)"/>`;
        if (p.n !== undefined) s += `<g transform="translate(${(p.x + 5).toFixed(2)},${(p.y + 5.4).toFixed(2)})"><circle r="3.4" fill="#8b5bd6" stroke="#fff3c4" stroke-width=".6"/><text class="pic-hex-n" y="1.9" text-anchor="middle">${p.n}</text></g>`;
        return s;
    }).join('');
    const w = maxX - minX;
    const h = maxY - minY;
    return `<svg class="pic-map" viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}" width="${(w * scale).toFixed(0)}" height="${(h * scale).toFixed(0)}" aria-hidden="true">${body}</svg>`;
}

// ---- 部品 ----
// ui.js の ICONS と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const ICONS = {
    C: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="#f0c24a" stroke="#7d5a0c" stroke-width="1.2"/><circle cx="8" cy="8" r="3.4" fill="none" stroke="#7d5a0c" stroke-width="1"/></svg>',
    W: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="4.6" r="2.8" fill="#d9a066" stroke="#5a3514" stroke-width="1"/><path d="M3 14.5v-2.6a5 5 0 0 1 10 0v2.6Z" fill="#d9a066" stroke="#5a3514" stroke-width="1"/></svg>',
    P: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.4l2.4 3.2L8 7.8 5.6 4.6Z" fill="#efe6ff" stroke="#4a3a78" stroke-width="1"/><path d="M4.2 14.6 6 8.2h4l1.8 6.4Z" fill="#efe6ff" stroke="#4a3a78" stroke-width="1"/></svg>',
    PW: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.4" fill="#8b5bd6" stroke="#3a1f66" stroke-width="1.2"/><path d="M8.8 3.4 5.6 8.6h2.6l-1 4 3.2-5.2H7.8Z" fill="#fff3c4"/></svg>',
    VP: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.3l2 4.3 4.6.5-3.4 3.1 1 4.6L8 11.5l-4.2 2.3 1-4.6L1.4 6.1 6 5.6Z" fill="#f4cf5d" stroke="#7d5a0c" stroke-width="1"/></svg>',
    spade: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M7.2 1.5h1.6v6H7.2Z" fill="#8a5a2b"/><path d="M4.6 7.4h6.8v3.4a3.4 3.4 0 0 1-6.8 0Z" fill="#c9cfd6" stroke="#3a4048" stroke-width="1"/></svg>'
};
// ui.js の魔力の器と同じ形（3つ目の器だけ濃い）
const bowls = (power, note = '') => `<div class="pic-labeled"><span class="bowls">${ICONS.PW}<span>${power[0]}</span><span>${power[1]}</span><span class="b3">${power[2]}</span></span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const building = (type, faction = ME) => `<span class="pic-bld">${buildingSvg(type, color(faction), { size: 26 })}<span class="pic-note">${BUILDING_INFO[type].name}</span></span>`;
const cost = (c) => Object.entries(c).map(([k, v]) => `${ICONS[k]}${v}`).join(' ');

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const panel = (body, note = '') => { const board = `<div class="pic-panel">${body}</div>`; return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board; };
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // 変換と建設：隣の土地を鋤で自分の地形に変え、住居を建てる
    transform: () => {
        const from = 'lakes';
        const spades = wheelDistance(from, ME.terrain, TERRAINS);
        const before = hexMap([{ c: 0, r: 0, t: ME.terrain, b: 'D' }, { c: 1, r: 0, t: from, mark: 'pick' }]);
        const after = hexMap([{ c: 0, r: 0, t: ME.terrain, b: 'D' }, { c: 1, r: 0, t: ME.terrain, b: 'D', mark: 'pick' }]);
        return row(`${panel(`${before}${arrow}${after}`, `${TERRAIN_INFO[from].name} → ${TERRAIN_INFO[ME.terrain].name}（魔女の地形）`)}${caption([
            `輪で${spades}つ隣：${ICONS.spade}${spades}つ = ${ICONS.W}${SPADE_WORKERS[0] * spades}`,
            `住居は ${cost(ME.cost.D)}`
        ])}`);
    },

    // 改良：住居→交易所→寺院か要塞、寺院→聖域
    upgrade: () => row(`<div class="pic-stack pic-left">${panel(`${building('D')}${arrow}${building('TP')}${arrow}${building('TE')}${arrow}${building('SA')}`)}${panel(`${building('TP')}${arrow}${building('SH')}`)}</div>${caption([
        '寺院・聖域を建てると恩恵タイル',
        '要塞で勢力の強い力が使える'
    ])}`, 'pic-col'),

    // 司祭を送る：最初の置き場は3つ、ほかは2つ進む
    priest: () => {
        const fire = CULT_INFO.fire;
        const spots = PRIEST_SPOTS.map((n, i) => `<span${i === 0 ? ` class="pic-taken" style="background:${color(ME)}"` : ''}>${i === 0 ? ICONS.P : n}</span>`).join('');
        return row(`${panel(`<div class="cult-col pic-cult"><div class="cult-head" style="background:${fire.color}">${fire.name}</div><div class="cult-spots">${spots}</div></div>`)}${caption([
            `最初の置き場に送ると${PRIEST_SPOTS[0]}つ進む`,
            `ほかの置き場は${PRIEST_SPOTS[1]}つ。司祭は戻らない`
        ])}`);
    },

    // 魔力をもらう：1つ目→2つ目、1つ目が空になったら2つ目→3つ目
    power: () => row(`${panel(`${bowls([2, 3, 0], 'いま')}${arrow}${bowls([0, 3, 2], '魔力4をもらう')}`)}${caption([
        '1つ目の2つが2つ目へ',
        '残りの2つは2つ目から3つ目へ',
        '使うと3つ目から1つ目へ戻る'
    ])}`),

    // 燃やす：2つ目の2つのうち1つを捨て、1つを3つ目へ
    burn: () => row(`${panel(`${bowls([0, 4, 0])}${arrow}${bowls([0, 2, 1], '1回燃やす')}`)}${caption([
        '2つ目の2つのうち、1つは捨てる',
        'もう1つが3つ目へ。すぐ使える'
    ])}`),

    // 隣に建てられたら魔力をもらう（もらう魔力より1少ない勝利点を払う）
    leech: () => {
        const gain = BUILDING_INFO.TP.power + BUILDING_INFO.D.power;
        return row(`${panel(hexMap([
            { c: 0, r: 0, t: ME.terrain, b: 'TP', n: BUILDING_INFO.TP.power },
            { c: 1, r: 0, t: OTHER.terrain, b: 'D', f: OTHER, mark: 'pick' },
            { c: 0, r: 1, t: ME.terrain, b: 'D', n: BUILDING_INFO.D.power }
        ]), '湖の人が建てた')}${caption([
            `隣の自分の建物：${BUILDING_INFO.TP.name}${BUILDING_INFO.TP.power}＋${BUILDING_INFO.D.name}${BUILDING_INFO.D.power}`,
            `${ICONS.PW}${gain}をもらい、${ICONS.VP}${gain - 1}を払う`,
            'もらわないこともできる'
        ])}`);
    },

    // 町：つながった建物4つ以上で、魔力の合計が7以上
    town: () => {
        const list = ['D', 'TP', 'TE', 'SH'];
        const sum = list.reduce((s, b) => s + BUILDING_INFO[b].power, 0);
        return row(`${panel(hexMap([
            { c: 0, r: 0, t: ME.terrain, b: 'D', n: BUILDING_INFO.D.power },
            { c: 1, r: 0, t: ME.terrain, b: 'TP', n: BUILDING_INFO.TP.power },
            { c: 0, r: 1, t: ME.terrain, b: 'TE', n: BUILDING_INFO.TE.power },
            { c: 1, r: 1, t: ME.terrain, b: 'SH', n: BUILDING_INFO.SH.power }
        ]), '数は建物の魔力')}${caption([
            `つながった建物 ${list.length}つ`,
            `${list.map(b => BUILDING_INFO[b].power).join('＋')} = ${sum}（${TOWN_POWER}以上）`,
            '→ 町になる'
        ])}`);
    },

    // 終わりの得点：宗教の段の順位と、建物のつながりの順位
    score: () => {
        const fire = CULT_INFO.fire;
        const ranks = [[7, OTHER], [5, ME], [2, FACTIONS.giants]].map(([n, f], i) =>
            `<div class="cult-cell"><span class="n">${n}</span><span class="dot" style="background:${color(f)}"></span><b>${i + 1}位 ${CULT_VP[i]}点</b></div>`).join('');
        return row(`${panel(`<div class="cult-col pic-cult"><div class="cult-head" style="background:${fire.color}">${fire.name}</div>${ranks}</div>`)}${caption([
            `宗教は4つの段それぞれで ${CULT_VP.join('・')}点`,
            `建物のつながりの大きさは ${NETWORK_VP.join('・')}点`
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
}
