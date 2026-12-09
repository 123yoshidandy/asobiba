/**
 * 遊び方の図：地図と同じ部品（地形の色と模様・部隊の印・置く数の丸・コイン）で、小さな場面を描く（docs/help-pictures.md）
 * 地図の領域は六角マスの集まりで、切り取ると形がわかりにくいので、1つの領域を大きな六角1つで描く
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：pick / cost / dice / attack / start / decline / score
 */

import { RACES, POWERS, TERRAINS, DIE_FACES, comboName } from './data.js';
import { PLAYER_COLORS, PLAYER_TEXT, PLAYER_LINES, coinIcon, tokenSvg } from './art.js';

const ME = 0; // 図の中の自分（赤）
const OTHER = 1; // 図の中の相手（青）
const R = 16; // 図の六角の半径（地図の HEX_R の 1.6 倍）
const W = Math.sqrt(3) * R;
const PX = 1.6; // viewBox の 1 を何 px で描くか
const BASE = 2; // 守りの基本の数（rules.js の defenseOf と同じ）

const hexPoints = (x, y) => [0, 1, 2, 3, 4, 5].map(k => {
    const a = Math.PI / 180 * (60 * k - 90);
    return `${(x + R * Math.cos(a)).toFixed(1)},${(y + R * Math.sin(a)).toFixed(1)}`;
}).join(' ');

// 部隊の印（地図の部隊と同じ丸。declined は灰色）
function token(x, y, seat, n, declined = false) {
    const fill = declined ? '#6a665f' : PLAYER_COLORS[seat];
    const line = declined ? PLAYER_COLORS[seat] : PLAYER_LINES[seat];
    const text = declined ? '#ffffff' : PLAYER_TEXT[seat];
    return `<g transform="translate(${x} ${y})"><circle r="6.4" fill="${fill}" stroke="${line}" stroke-width="${declined ? 1.6 : 1}"/><text y="2.7" text-anchor="middle" class="pic-tok" fill="${text}">${n}</text></g>`;
}

// 置く数の丸（地図の .cost と同じ金の丸）
const cost = (x, y, n) => `<g transform="translate(${x} ${y})" class="pic-cost"><circle r="6.6"/><text y="2.8" text-anchor="middle">${n}</text></g>`;

// 領域を六角1つで描く。cells：[{ q, r, t（地形）, tok: [seat, n, declined], cost, mark（印の id）, ng（✕）, hl（金の枠）}]
function hexes(cells) {
    const pos = (c) => ({ x: W * (c.q + c.r / 2), y: 1.5 * R * c.r });
    const ps = cells.map(pos);
    const minX = Math.min(...ps.map(p => p.x)) - W / 2 - 2;
    const maxX = Math.max(...ps.map(p => p.x)) + W / 2 + 2;
    const minY = Math.min(...ps.map(p => p.y)) - R - 2;
    const maxY = Math.max(...ps.map(p => p.y)) + R + 2;
    const body = cells.map((c, i) => {
        const { x, y } = ps[i];
        const parts = [`<polygon points="${hexPoints(x, y)}" fill="${TERRAINS[c.t].color}" stroke="#2a2017" stroke-width="1.1"/>`];
        parts.push(`<use href="#t-${c.t}" transform="translate(${x} ${(y - (c.tok ? 7 : 0)).toFixed(1)}) scale(${c.tok ? 0.8 : 1.1})"/>`);
        if (c.mark) parts.push(`<use href="#m-${c.mark}" transform="translate(${(x - 8).toFixed(1)} ${y + 5}) scale(1.1)"/>`);
        if (c.tok) parts.push(token(c.mark ? x + 3 : x, y + 5, ...c.tok));
        if (c.cost !== undefined) parts.push(cost(x + 9, y - 8, c.cost));
        if (c.hl) parts.push(`<polygon points="${hexPoints(x, y)}" fill="none" stroke="#e9b949" stroke-width="2.4"/>`);
        if (c.ng) parts.push(`<g class="pic-ng"><circle cx="${x}" cy="${y}" r="7.5"/><path d="M${x - 3.6} ${y - 3.6}l7.2 7.2M${x + 3.6} ${y - 3.6}l-7.2 7.2"/></g>`);
        return parts.join('');
    }).join('');
    const w = maxX - minX;
    const h = maxY - minY;
    return `<svg class="pic-hexes" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${Math.round(w * PX)}" height="${Math.round(h * PX)}" aria-hidden="true">${body}</svg>`;
}

const tok = (seat, n, declined = false) => tokenSvg(seat, n, declined, 20);
const coins = (n) => `<span class="pic-coins">${coinIcon(15).repeat(n)}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const fig = (body, label) => `<span class="pic-fig">${body}${label ? note(label) : ''}</span>`;
// サイコロの面（援軍のサイコロ）
const die = (n, hit) => `<span class="pic-die${hit ? ' hit' : ''}">${n || '–'}</span>`;

const SCENES = {
    // 組を選ぶ：飛ばした組に1金ずつ置く。部隊は種族＋特殊能力
    pick: () => {
        const combos = [['humans', 'hill'], ['elves', 'flying'], ['ratmen', 'commando']];
        const list = combos.map(([race, power], i) => `<div class="pic-combo${i === 2 ? ' chosen' : ''}">
            <span class="pic-combo-pay">${i < 2 ? `${coinIcon(15)}<b>+1</b>` : '<b>選ぶ</b>'}</span>
            <span class="pic-combo-name">${comboName(race, power)}</span></div>`).join('');
        const r = RACES.ratmen.tokens;
        const p = POWERS.commando.tokens;
        return row(`<div class="pic-combos">${list}</div>${caption([
            '3番目を選ぶ → 飛ばした2組に1金ずつ置く',
            `部隊 = ${RACES.ratmen.name} ${r} + ${POWERS.commando.name} ${p} = <b>${r + p}体</b>`
        ])}`, 'pic-stack');
    },

    // 征服に要る数：2 ＋ そこにいる部隊 ＋ 山
    cost: () => row(`${hexes([
        { q: 0, r: 0, t: 'farm', cost: BASE },
        { q: 1, r: 0, t: 'hill', tok: [OTHER, 1], cost: BASE + 1 },
        { q: 2, r: 0, t: 'mountain', cost: BASE + 1 },
        { q: 3, r: 0, t: 'sea', ng: true }
    ])}${caption([
        `空の${TERRAINS.farm.name} ${arrow} <b>${BASE}体</b>`,
        `相手1体の${TERRAINS.hill.name} ${arrow} ${BASE} + 1 = <b>${BASE + 1}体</b>`,
        `${TERRAINS.mountain.name} ${arrow} ${BASE} + 1 = <b>${BASE + 1}体</b>　${TERRAINS.sea.name}は取れない`
    ])}`, 'pic-stack'),

    // 援軍のサイコロ：手の残りで足りないときに、最後に1回だけ
    dice: () => row(`${hexes([{ q: 0, r: 0, t: 'forest', cost: BASE + 1 }])}${caption([
        `手に ${tok(ME, 1)} 1体、要るのは ${BASE + 1}体`,
        `<span class="pic-dice">${DIE_FACES.map(n => die(n, 1 + n >= BASE + 1)).join('')}</span>`,
        `${DIE_FACES.filter(n => 1 + n >= BASE + 1).join('・')}が出れば足りる。1体を置いて征服`
    ])}`),

    // 攻められた側：1体を失い、残りは手に戻って置き直す
    attack: () => row(`${fig(hexes([{ q: 0, r: 0, t: 'farm', tok: [OTHER, 3] }]), '前')}${arrow}${fig(hexes([{ q: 0, r: 0, t: 'farm', tok: [ME, BASE + 3], hl: true }]), '後')}${caption([
        `${tok(OTHER, 3)}の領域は ${BASE} + 3 = <b>${BASE + 3}体</b>で取る`,
        `相手は1体を失い、${tok(OTHER, 2)}は手に戻って置き直す`
    ])}`),

    // 番の初め：各領域に1体ずつ残して、ほかを手に戻す
    start: () => row(`${hexes([
        { q: 0, r: 0, t: 'hill', tok: [ME, 4] },
        { q: 1, r: 0, t: 'forest', tok: [ME, 3] },
        { q: 0, r: 1, t: 'swamp', tok: [ME, 2] }
    ])}${arrow}${hexes([
        { q: 0, r: 0, t: 'hill', tok: [ME, 1] },
        { q: 1, r: 0, t: 'forest', tok: [ME, 1] },
        { q: 0, r: 1, t: 'swamp', tok: [ME, 1] }
    ])}${caption([`1体ずつ残し、${tok(ME, 6)}を手に戻して征服する`])}`),

    // 衰退：各領域に1体だけ残って灰色に。前に衰退した種族は消える
    decline: () => row(`${hexes([
        { q: 0, r: 0, t: 'hill', tok: [ME, 3] },
        { q: 1, r: 0, t: 'swamp', tok: [ME, 1, true] }
    ])}${arrow}${hexes([
        { q: 0, r: 0, t: 'hill', tok: [ME, 1, true] },
        { q: 1, r: 0, t: 'swamp' }
    ])}${caption([
        `衰退 ${arrow} 1体だけ残って灰色 ${tok(ME, 1, true)}`,
        '前に衰退していた種族は消える'
    ])}`),

    // 得点：領域1つにつき1金。種族や特殊能力のボーナスも足す
    score: () => row(`${hexes([
        { q: 0, r: 0, t: 'farm', tok: [ME, 3] },
        { q: 1, r: 0, t: 'forest', tok: [ME, 2] },
        { q: 0, r: 1, t: 'farm', tok: [ME, 2] },
        { q: 1, r: 1, t: 'hill', tok: [ME, 1, true] }
    ])}${caption([
        `領域4つ ${arrow} ${coins(4)}`,
        `${RACES.humans.name}なら${TERRAINS.farm.name}2つで ${coins(2)}`,
        '4 + 2 = <b>6金</b>'
    ])}`)
};

export const pic = (name) => SCENES[name]();
