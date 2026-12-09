/**
 * 遊び方の図：盤面と同じ部品（地形の六角形・場所のしるし・家・光るマス）で、小さな場面を描く（docs/help-pictures.md）
 * 盤面と同じ尖った頭の六角形（#t-G など）を数マスだけ並べる
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：build / nobuild / castle / tile / fishermen / hermits / end
 */

import { TERRAINS, LOCATIONS, KING_CARDS, CASTLE_POINTS } from './boards.js';
import { HEX_R, HEX_W, HEX_POINTS, PLAYER_COLORS, PLAYER_LINES, terrainHex, houseSvg } from './art.js';

const ME = 0; // 図の中の自分（赤）
const OTHER = 1; // 図の中の相手（青）
const PX = 2.1; // viewBox の 1 を何 px で描くか（マスの幅 36px ほど）
const HOUSES = 40; // 1人の家の数（game.js の HOUSES と同じ。game.js は読み込まない）

// マスを並べる。cells：[{ q, r, t（地形）, loc（場所の id）, house（席）, pick（光る）, ng（✕）, num（金の丸の数字）}]
function hexes(cells, px = PX) {
    const pos = (c) => ({ x: HEX_W * (c.q + c.r / 2), y: HEX_R * 1.5 * c.r });
    const ps = cells.map(pos);
    const minX = Math.min(...ps.map(p => p.x)) - HEX_W / 2 - 1;
    const maxX = Math.max(...ps.map(p => p.x)) + HEX_W / 2 + 1;
    const minY = Math.min(...ps.map(p => p.y)) - HEX_R - 1;
    const maxY = Math.max(...ps.map(p => p.y)) + HEX_R + 1;
    const body = cells.map((c, i) => {
        const { x, y } = ps[i];
        const parts = [`<use href="#t-${c.loc ? 'L' : c.t}"/>`];
        if (c.loc) parts.push(`<use href="#l-${c.loc}" transform="scale(1.05)"/>`);
        parts.push(`<polygon points="${HEX_POINTS}" class="t-line"/>`);
        if (c.pick) parts.push(`<polygon points="${HEX_POINTS}" transform="scale(.9)" class="pic-pick"/>`);
        if (c.house !== undefined) parts.push(`<use href="#house" transform="translate(0 .4) scale(1.15)" fill="${PLAYER_COLORS[c.house]}" stroke="${PLAYER_LINES[c.house]}" stroke-width=".8"/>`);
        if (c.ng) parts.push('<g class="pic-ng"><circle r="4.6"/><path d="M-2.2-2.2l4.4 4.4M2.2-2.2l-4.4 4.4"/></g>');
        if (c.num !== undefined) parts.push(`<g transform="translate(5.2 -5.6)" class="pic-num"><circle r="3.6"/><text y="1.6" text-anchor="middle">${c.num}</text></g>`);
        return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})">${parts.join('')}</g>`;
    }).join('');
    const w = maxX - minX;
    const h = maxY - minY;
    return `<svg class="pic-hexes" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${Math.round(w * px)}" height="${Math.round(h * px)}" aria-hidden="true">${body}</svg>`;
}

const house = (seat = ME) => houseSvg(seat, 18);
const thex = (t) => terrainHex(t, 20);
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const card = (t) => `<span class="pic-card">${terrainHex(t, 26)}<span>${TERRAINS[t].name}</span></span>`;

const SCENES = {
    // 手番：地形カードの地形に3軒。自分の家の隣があれば必ずそこ
    build: () => row(`${card('T')}${arrow}${hexes([
        { q: 0, r: 0, t: 'G', house: ME },
        { q: 1, r: 0, t: 'T', pick: true },
        { q: -1, r: 1, t: 'T', pick: true },
        { q: 0, r: 1, t: 'W' },
        { q: 2, r: 0, t: 'G' },
        { q: 3, r: 0, t: 'T', ng: true }
    ])}${caption([
        `${TERRAINS.T.name}で${house()}の隣（光るマス）に建てる。離れた森（✕）は不可`
    ])}`, 'pic-full'),

    // 建てられないマス
    nobuild: () => row(`${hexes([
        { q: 0, r: 0, t: 'W', ng: true },
        { q: 1, r: 0, t: 'M', ng: true },
        { q: 2, r: 0, t: 'K', ng: true },
        { q: 3, r: 0, loc: 'oracle', ng: true }
    ])}${caption([`${TERRAINS.W.name}・${TERRAINS.M.name}・${TERRAINS.K.name}・場所には建てられない`])}`, 'pic-stack'),

    // 城に隣接すると、城1つにつき3点
    castle: () => row(`${hexes([
        { q: 0, r: 0, t: 'K', num: CASTLE_POINTS },
        { q: 1, r: 0, t: 'F', house: ME },
        { q: -1, r: 1, t: 'G' },
        { q: 0, r: 1, t: 'D', house: OTHER }
    ])}${caption([
        `${thex('K')}${TERRAINS.K.name}に隣接して建てると`,
        `城1つにつき <b>${CASTLE_POINTS}点</b>（${house(ME)}も${house(OTHER)}も）`
    ])}`),

    // 場所タイル：隣接して建てるともらえる。使えるのは次の手番から
    tile: () => row(`${hexes([
        { q: 0, r: 0, loc: 'farm' },
        { q: 1, r: 0, t: 'G', house: ME },
        { q: -1, r: 1, t: 'G' },
        { q: 0, r: 1, t: 'G', pick: true }
    ])}${caption([
        `${LOCATIONS.farm.name}の隣に ${house()} ${arrow} タイル1枚`,
        '<b>次の手番から</b>、3軒の前か後に1回',
        `${LOCATIONS.farm.name}：${TERRAINS.G.name}にもう1軒（光るマス）`
    ])}`),

    // 王のカードの例：漁師
    fishermen: () => row(`${hexes([
        { q: 0, r: 0, t: 'W' },
        { q: 1, r: 0, t: 'W' },
        { q: -1, r: 1, t: 'G', house: ME, num: 1 },
        { q: 0, r: 1, t: 'F', house: ME, num: 1 },
        { q: 1, r: 1, t: 'D', house: ME, num: 1 },
        { q: -1, r: 2, t: 'G', house: ME }
    ])}${caption([
        `<b>${KING_CARDS.fishermen.name}</b>：水に隣接する家1軒につき1点`,
        '1 + 1 + 1 = <b>3点</b>（下の1軒は水に接しない）'
    ])}`),

    // 王のカードの例：隠者（集落の数）
    hermits: () => row(`${hexes([
        { q: 0, r: 0, t: 'G', house: ME, num: 1 },
        { q: 1, r: 0, t: 'G', house: ME },
        { q: 2, r: 0, t: 'T' },
        { q: 3, r: 0, t: 'T', house: ME, num: 2 },
        { q: 4, r: 0, t: 'D' },
        { q: 5, r: 0, t: 'C', house: ME, num: 3 }
    ], 1.9)}${caption([
        `<b>${KING_CARDS.hermits.name}</b>：集落（隣り合う家のかたまり）1つにつき1点`,
        '離れたかたまりが3つ ⇒ <b>3点</b>'
    ])}`, 'pic-stack'),

    // 終わり：だれかが最後の家を建てたら、その巡の最後の人まで
    end: () => row(caption([
        `${house()} 残り <b>0軒</b>（1人 ${HOUSES}軒）`,
        `${arrow} その巡の最後の人まで続けて終わり`
    ]), 'pic-plain')
};

export const pic = (name) => SCENES[name]();
