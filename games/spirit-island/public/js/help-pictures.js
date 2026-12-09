/**
 * 遊び方の図：画面と同じ部品（島の地図・駒の図柄・力のカード・侵略者の欄）で、小さな場面を描く（docs/help-pictures.md）
 * 地図は本物の mapSvg に図のための島（ボード A の1枚）を渡して描き、viewBox で一部だけを切り取る
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：win / turn / cards / invader / ravage / blight / presence
 */

import { mapSvg, SYMBOLS, TERRAIN_COLORS } from './map.js';
import {
    BOARDS, COASTAL, LOCAL_ADJ, CARD, SPIRITS, ELEMENT_NAMES, ELEMENT_SHORT, INVADER_DAMAGE, DAHAN_HEALTH, DAHAN_DAMAGE, TERRAINS
} from './data.js';

// 駒の図柄（map.js の SYMBOLS の中身を、そのまま小さな SVG にする。id に頼らないので、地図がない画面でも描ける）
const SYM = Object.fromEntries([...SYMBOLS.matchAll(/<symbol id="sym-(\w)" viewBox="0 0 20 20">([\s\S]*?)<\/symbol>/g)].map(m => [m[1], m[2]]));
const SPIRIT_COLOR = SPIRITS.river.color; // 図の中の精霊（奔流）
const tok = (k, n = 0) => `<span class="pic-tok"><svg viewBox="0 0 20 20" aria-hidden="true"${k === 'P' || k === 'S' ? ` style="color:${SPIRIT_COLOR}"` : ''}>${SYM[k]}</svg>${n > 1 ? `<b>${n}</b>` : ''}</span>`;
const toks = (list) => `<span class="pic-toks">${list.map(k => tok(k)).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// ui.js の elementChip と同じ（元素の丸）
const ELEMENT_COLORS = { sun: '#f2c230', moon: '#a7b2d6', fire: '#e2572b', air: '#bfe0ee', water: '#3d8fd9', earth: '#8b6b3e', plant: '#4caf50', animal: '#c0392b' };
const elementChip = (e) => `<i class="el" style="--ec:${ELEMENT_COLORS[e]}" title="${ELEMENT_NAMES[e]}">${ELEMENT_SHORT[e]}</i>`;
// ui.js の cardHtml と同じ形の札（押せないよう span にする）
const cardHtml = (id) => {
    const c = CARD[id];
    return `<span class="pcard ${c.speed}"><span class="cost">${c.cost}</span><b class="cname">${c.name}</b>`
        + `<span class="els">${c.elements.map(elementChip).join('')}</span><span class="ctext">${c.text}</span></span>`;
};
// ui.js の renderTrack の欄と同じ形（荒らし・建設のカード）
const slot = (label, t, cls) => `<span class="slot ${cls}"><small>${label}</small><i class="sw" style="background:${TERRAIN_COLORS[t]}"></i><b>${TERRAINS[t]}</b></span>`;

// 図のための島：ボード A の1枚。lands は { 土地の番号: { inv: 'TE', dahan: 2, blight: 1, presence: 1 } }
function island(lands, { sacred = [], ravage = null, build = null } = {}) {
    const terrain = BOARDS[0].terrain;
    return {
        n: 1,
        spirits: [{ key: 'river', sacred: sacred.map(num => num - 1) }],
        invader: { ravage, build },
        lands: terrain.split('').map((t, i) => {
            const L = lands[i + 1] ?? {};
            return {
                id: i, board: 0, num: i + 1, terrain: t, coastal: COASTAL.includes(i + 1), adj: LOCAL_ADJ[i + 1].map(x => x - 1),
                inv: [...(L.inv ?? '')].map(k => ({ k })), dahan: Array(L.dahan ?? 0).fill(DAHAN_HEALTH),
                blight: L.blight ?? 0, presence: [L.presence ?? 0], defend: 0
            };
        })
    };
}

// 地図の一部（box：切り取る範囲 "x y w h"。extra：上に重ねる SVG の要素）
function map(view, box, { picks = null, extra = '' } = {}) {
    return mapSvg(view, { picks })
        .replace(/<text class="board-letter"[^>]*>[^<]*<\/text>/g, '')
        .replace(/<text class="land-name"[^>]*>[^<]*<\/text>/g, '')
        // 選べる土地の光る枠は動くので、図では止まった枠にする
        .replace(/class="land pick/g, 'class="land pic-range')
        .replace(/viewBox="[^"]*"/, `viewBox="${box}"`)
        .replace('class="map-svg"', 'class="map-svg pic-map"')
        .replace('role="img" aria-label="島の地図"', 'aria-hidden="true"')
        .replace('</svg>', `${extra}</svg>`);
}

const SCENES = {
    // 勝ち：恐怖の段階が上がるほど、なくす駒が減る
    win: () => row(`<div class="pic-win">
        <span class="pic-stage">段階1</span>${toks(['E', 'T', 'C'])}<span>がすべていない</span>
        <span class="pic-stage">段階2</span>${toks(['T', 'C'])}<span>がない</span>
        <span class="pic-stage">段階3</span>${toks(['C'])}<span>がない</span>
    </div>${caption([`恐怖カードを集めると段階が上がる ${arrow} 勝ちの条件がゆるくなる`])}`, 'pic-stack'),

    // ターンの流れ：精霊 → 速い力 → 侵略者 → 遅い力 → 時が過ぎる
    turn: () => row(`<div class="pic-flow">
        <span class="pic-ph">精霊<small>成長・カード</small></span>${arrow}
        <span class="pic-ph fast">速い力</span>${arrow}
        <span class="pic-ph inv">侵略者<small>荒らし・建設・探検</small></span>${arrow}
        <span class="pic-ph slow">遅い力</span>${arrow}
        <span class="pic-ph">時が過ぎる</span>
    </div>`, 'pic-plain'),

    // 力のカード：帯の色で速い・遅い、右上の数字が費用
    cards: () => row(`<div class="pic-cards">${cardHtml('flash')}${cardHtml('storm')}</div>${caption([
        '左の帯：<b class="pic-fast">赤＝速い力</b>・<b class="pic-slow">青＝遅い力</b>',
        `右上の数字 ${arrow} 費用（エネルギー）`,
        `${elementChip('sun')}${elementChip('water')} 元素。合計で生まれ持つ力が強くなる`
    ])}`, 'pic-stack'),

    // 侵略者の欄と地図の印：荒らし（赤い三角）・建設（橙の四角）
    invader: () => row(`<div class="pic-track">${slot('荒らし', 'W', 'ravage')}${slot('建設', 'S', 'build')}</div>
        <div class="pic-pair">${map(island({ 4: { inv: 'E' }, 5: { inv: 'TE' } }, { ravage: '1W', build: '1S' }), '116 -2 114 168')}${caption([
            `<svg class="pic-mark" viewBox="0 0 12 10" aria-hidden="true"><path class="mark-ravage" d="M6 1l5 8H1z"/></svg> 次に荒らされる（${TERRAINS.W}）`,
            `<svg class="pic-mark" viewBox="0 0 12 10" aria-hidden="true"><rect class="mark-build" x="2" y="1" width="8" height="8" rx="1.5"/></svg> 次に建設される（${TERRAINS.S}）`,
            '侵略者のいる土地だけで起きる'
        ])}</div>`, 'pic-stack'),

    // 荒らし：町と探検者のダメージ → 荒廃。生き残ったダハンが反撃
    ravage: () => {
        const dmg = INVADER_DAMAGE.T + INVADER_DAMAGE.E;
        return row(`<div class="pic-panel">${toks(['T', 'E', 'D', 'D'])}</div>${arrow}<div class="pic-panel">${toks(['T', 'E', 'D', 'B'])}</div>${caption([
            `町${INVADER_DAMAGE.T} ＋ 探検者${INVADER_DAMAGE.E} ＝ <b>${dmg}ダメージ</b>`,
            `2以上 ${arrow} ${tok('B')} 荒廃が1つ`,
            `ダハン（体力${DAHAN_HEALTH}）が1体倒れ、残った1体が<b>${DAHAN_DAMAGE}ダメージ</b>で反撃`
        ])}`);
    },

    // 荒廃：存在が壊れる。すでに荒廃のある土地なら、となりへ連鎖
    blight: () => row(`${map(island({ 1: { blight: 1, presence: 1 }, 2: { dahan: 1 } }), '30 -2 126 170', {
        extra: '<path class="pic-chain" d="M92 66 L95 112" marker-end="url(#pic-head)"/><defs><marker id="pic-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#fff"/></marker></defs>'
    })}${caption([
        `荒廃が置かれる ${arrow} その土地の ${tok('P')} 存在が1つ壊れる`,
        `${tok('B')} がすでにある ${arrow} となりの土地へ<b>連鎖</b>（矢印）`
    ])}`),

    // 存在と範囲：存在から範囲1は、その土地ととなり。2つあれば聖地
    presence: () => row(`${map(island({ 1: { presence: 2 }, 2: { inv: 'E' }, 4: { dahan: 1 } }, { sacred: [1] }), '30 -2 200 170', {
        picks: new Set([0, 1, 3])
    })}${caption([
        `${tok('S')} 存在が2つ ＝ <b>聖地</b>`,
        `存在から範囲1 ${arrow} その土地と、となりの土地（金の枠）`
    ])}`)
};

export const pic = (name) => SCENES[name]();
