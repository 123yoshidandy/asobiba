/**
 * 遊び方の図：盤と同じ部品（地図の .cell・地形の図柄・shapeHtml の形・カード欄のクラス）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：card / place / ruins / season / monster / ambush / mountain
 * 地形の図柄の symbol は、ページの #symbols（ui.js が入れる）を使う
 */

import { icon, shapeHtml } from './art.js';
import { exploreCard, ambushCard, SEASONS, EDICT_LETTERS, TERRAIN_NAMES } from './cards.js';

// 地図の切れ端。rows は1文字ずつ：
//   F 森・V 村・A 畑・W 水・X 異形・M 山・. 空き・R 廃墟（空き）
//   小文字 f v a w x：いま描く形（白い縁）。! は置けない形（赤い縁）、n は廃墟で描く所（金の縁）
//   m は置けない形が重なった山。- は異形に接する空き（−1）、$ は囲まれた山（コイン）
const LETTERS = { F: 'forest', V: 'village', A: 'farm', W: 'water', X: 'monster', M: 'mountain' };
function map(rows) {
    const cols = rows[0].length;
    const cells = rows.join('').split('').map(ch => {
        const lower = LETTERS[ch.toUpperCase()];
        if (ch === 'R') return `<span class="cell empty ruin">${icon('ruins', 'ruin-mark')}</span>`;
        if (ch === 'n') return `<span class="cell empty ruin need">${icon('ruins', 'ruin-mark')}</span>`;
        if (ch === '-') return '<span class="cell empty pic-minus">−1</span>';
        if (ch === 'm') return `<span class="cell t-mountain ghost bad">${icon('mountain')}</span>`;
        if (ch === '!') return '<span class="cell empty ghost bad"></span>';
        if (ch === '$') return `<span class="cell t-mountain">${icon('mountain')}<span class="mcoin">${icon('coin')}</span></span>`;
        if (ch === '.') return '<span class="cell empty"></span>';
        if (ch === ch.toLowerCase() && lower) return `<span class="cell empty ghost good g-${lower}">${icon(lower)}</span>`;
        return `<span class="cell t-${lower}">${icon(lower)}</span>`;
    }).join('');
    return `<div class="map pic-map" style="--cols:${cols};--rows:${rows.length}">${cells}</div>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;

const SCENES = {
    // 探索カード：形と地形の組を1つ選ぶ。コインつきの形なら +1 コイン
    card: () => {
        const card = exploreCard('river');
        const [a, b] = card.variants;
        return `<div class="pic"><div class="card-panel pic-card"><span class="card-head"><span class="card-name">${card.name}</span>
            <span class="card-sub"><span class="card-time">${icon('clock')}${card.time}</span></span></span>
            <span class="variants"><span class="variant on">${shapeHtml(a.cells, a.terrain, { coin: a.coin })}</span><span class="variant">${shapeHtml(b.cells, b.terrain)}</span></span></div>${caption([
            '形と地形の組を1つ選ぶ',
            `${icon('coin')}つきの形を描くと、コイン +1`,
            `${icon('clock')}の数字がカードの時間`
        ])}</div>`;
    },

    // 描く：回転・裏返しして空きマスへ。山や描いたマスには重ねられない
    place: () => `<div class="pic">${labeled(map([
        'Fff.', 'F.fM', '..f.', 'WW..'
    ]), '描ける')}${labeled(map([
        'F...', 'F!!m', '...!', 'WW..'
    ]), '✕ 山に重なる')}${caption(['回転・裏返ししてよい', '山・描いたマスには重ねられない'])}</div>`,

    // 廃墟：次の形は廃墟のマスにかけて描く
    ruins: () => `<div class="pic">${labeled(map([
        '....', '.n..'
    ]), '廃墟（金の縁）')}${arrow}${labeled(map([
        '..vv', 'vvv.'
    ]), '廃墟にかけて描く')}${caption(['かけられないときは、1×1 を好きな地形で'])}</div>`,

    // 季節ごとの勅令と長さ
    season: () => `<div class="pic"><div class="pic-seasons">${SEASONS.map(s => `<span class="pic-season"><b>${s.name}</b><span class="pic-letters">${s.edicts.map(i => EDICT_LETTERS[i]).join('+')}</span><span class="card-time">${icon('clock')}${s.time}</span></span>`).join('')}</div>${caption([
        'カードの時間の合計が、季節の長さに達したら得点',
        '勅令2枚 ＋ コイン − 異形の減点'
    ])}</div>`,

    // 異形に接する空きマス1つにつき −1
    monster: () => `<div class="pic">${map([
        'F--.', '-XX-', '.-X-', '..-F'
    ])}${caption([`${TERRAIN_NAMES.monster}に上下左右で接する空きマス`, '1つにつき <b>−1点</b>（ここでは −7点）', '埋めれば減点は消える'])}</div>`,

    // 襲撃：異形の形を隣の人の地図に描く
    ambush: () => {
        const card = ambushCard('goblin');
        return `<div class="pic"><div class="card-panel pic-card"><span class="card-head ambush"><span class="card-name">${card.name}</span><span class="card-note">襲撃</span></span>
            <span class="variants">${shapeHtml(card.cells, 'monster', { cls: 'big' })}</span></div>${caption([
            '異形の形を、隣の人の地図に描く',
            '相手の点が減る場所をねらう'
        ])}</div>`;
    },

    // 山の上下左右が埋まるとコイン
    mountain: () => `<div class="pic">${map([
        '.F.', 'V$W', '.A.'
    ])}${caption([`${TERRAIN_NAMES.mountain}の上下左右4マスが埋まった`, `→ コイン +1（${icon('coin')}）`, 'このあとの季節のたびに1点'])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
